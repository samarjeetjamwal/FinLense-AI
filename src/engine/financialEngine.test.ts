import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCVPSensitivity,
  computeFinancialPackage,
  computeReconciliation,
} from './financialEngine';
import {
  detectCurrencySymbol,
  detectExplicitCurrency,
  formatCurrency,
  parseFinancialNumber,
} from './numberParser';
import { parsePlainTextTrialBalance } from './textParser';
import {
  AETHERCLOUD_SAMPLE,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_OPENING_BALANCES,
  MERIDIAN_SAMPLE,
} from './sampleData';

test('parseFinancialNumber handles international, Indian, Kenyan Shilling, parentheses, Dr/Cr, and currency symbols', () => {
  assert.equal(parseFinancialNumber('1,234,567.89').value, 1234567.89);
  assert.equal(parseFinancialNumber('₹12,34,567.50').value, 1234567.5);
  assert.equal(parseFinancialNumber('KSh 1,250,000.00').value, 1250000);
  const kesCr = parseFinancialNumber('KES 45,000 Cr');
  assert.equal(kesCr.value, 45000);
  assert.equal(kesCr.side, 'credit');
  assert.equal(parseFinancialNumber('(45,000.25)').value, -45000.25);
  const dr = parseFinancialNumber('12,500 Dr');
  assert.equal(dr.value, 12500);
  assert.equal(dr.side, 'debit');
  const cr = parseFinancialNumber('$8,400.00 Cr');
  assert.equal(cr.value, 8400);
  assert.equal(cr.side, 'credit');
  assert.equal(parseFinancialNumber('—').value, 0);

  // Currency detection & formatting
  assert.deepEqual(detectCurrencySymbol('Trial Balance in KES (KSh)'), { symbol: 'KSh', code: 'KES' });
  assert.deepEqual(detectCurrencySymbol('Amounts in € EUR'), { symbol: '€', code: 'EUR' });
  assert.deepEqual(detectCurrencySymbol('Amounts in ₹ INR'), { symbol: '₹', code: 'INR' });
  assert.equal(formatCurrency(5265000, 'KSh'), 'KSh 5,265,000');
  assert.equal(formatCurrency(-460000, 'KSh', { accountingNegative: true }), '(KSh 460,000)');
  assert.equal(formatCurrency(5265000, 'KSh', { compact: true }), 'KSh 5.26M');
  assert.equal(formatCurrency(5265000, '€'), '€5,265,000');
  assert.equal(formatCurrency(5265000, '₹'), '₹52,65,000');
});

test('parsePlainTextTrialBalance extracts CSV and raw text rows and skips totals', () => {
  const csv = [
    'Code,Account Name,Debit,Credit',
    '1010,Cash & Bank,150000,',
    '4010,Product Sales Revenue,,150000',
    'Total,Total,150000,150000',
  ].join('\n');

  const parsed = parsePlainTextTrialBalance(csv);
  assert.equal(parsed.lines.length, 2);
  assert.equal(parsed.hasExplicitCurrency, false);
  const rec = computeReconciliation(parsed.lines);
  assert.equal(rec.isBalanced, true);
  assert.equal(rec.totalDebits, 150000);
  assert.equal(rec.totalCredits, 150000);
  assert.equal(parsed.lines[0].category, 'Current Assets');
  assert.equal(parsed.lines[1].category, 'Revenue');

  // Explicit currency detection distinguishes plain numbers from explicit markers
  assert.equal(detectExplicitCurrency('Code,Account,Debit,Credit\n1010,Cash,150000,0'), null);
  assert.deepEqual(detectExplicitCurrency('Trial Balance (INR)\n1010,Cash,₹150000,0'), {
    symbol: '₹',
    code: 'INR',
  });
  const inrParsed = parsePlainTextTrialBalance(
    'Acme India Pvt Ltd\nFY 2025-26\nCode,Account Name,Debit (INR),Credit (INR)\n1010,Cash,500000,0\n4010,Sales Revenue,0,500000'
  );
  assert.equal(inrParsed.hasExplicitCurrency, true);
  assert.equal(inrParsed.detectedCurrencyCode, 'INR');
  assert.equal(inrParsed.detectedCompanyName, 'Acme India Pvt Ltd');
});

test('Meridian sample obeys double-entry identity, IFRS 18 subtotals, and exact IAS 7 Cash Flow reconciliation', () => {
  const pkg = computeFinancialPackage(
    MERIDIAN_SAMPLE.lines,
    MERIDIAN_SAMPLE.adjustments,
    MERIDIAN_SAMPLE.openingBalances,
    MERIDIAN_SAMPLE.metadata
  );

  // Trial Balance Reconciliation
  assert.equal(pkg.reconciliation.isBalanced, true);
  assert.equal(pkg.reconciliation.totalDebits, 10400000);
  assert.equal(pkg.reconciliation.totalCredits, 10400000);

  // IFRS 18 Statement of Profit or Loss mandatory subtotals
  const pnl = pkg.incomeStatement;
  assert.equal(pnl.revenueFromOperations, 5265000); // 5,290,000 - 25,000 unearned
  assert.equal(pnl.cogs, 3050000); // 380,000 + 3,130,000 - 460,000
  assert.equal(pnl.grossProfit, 2215000);
  assert.equal(pnl.operatingProfit, pnl.ebitda - pnl.depreciationAndAmortization);
  assert.equal(pnl.profitBeforeFinancingAndTax, pnl.operatingProfit + pnl.investingIncome);
  assert.equal(pnl.ebt, pnl.profitBeforeFinancingAndTax - pnl.financeCosts);
  assert.equal(pnl.netProfit, pnl.ebt - pnl.taxExpense);

  // Balance Sheet exact double-entry proof
  assert.equal(pkg.balanceSheet.isBalanced, true);
  assert.equal(Math.abs(pkg.balanceSheet.balanceDifference), 0);

  // IAS 7 (IFRS 18 amended) Cash Flow exact reconciliation to Balance Sheet Cash
  assert.equal(pkg.cashFlow.mode, 'comparative');
  assert.equal(pkg.cashFlow.reconcilesToBalanceSheet, true);
  assert.equal(Math.abs(pkg.cashFlow.reconciliationGap), 0);
  assert.equal(pkg.cashFlow.closingCash, pkg.balanceSheet.cashAndEquivalents);

  // Fund Flow Statement balances Sources === Applications
  assert.equal(pkg.fundFlow.isBalanced, true);
  assert.equal(pkg.fundFlow.totalSources, pkg.fundFlow.totalApplications);

  // DuPont 3-Step and 5-Step ROE consistency
  assert.ok(pkg.duPont.roe3StepPct !== null && pkg.duPont.roe5StepPct !== null);
  assert.ok(Math.abs(pkg.duPont.roe3StepPct - pkg.duPont.roe5StepPct) < 0.25);

  // Altman Z-Score computed and zone matches Altman Z' threshold rules
  assert.ok(pkg.altmanZ.zScore !== null && pkg.altmanZ.zScore > 1.5);
  const expectedZone = pkg.altmanZ.zScore > 2.9 ? 'Safe' : pkg.altmanZ.zScore >= 1.23 ? 'Grey' : 'Distress';
  assert.equal(pkg.altmanZ.zone, expectedZone);
});

test('AetherCloud single-period SaaS sample works cleanly with estimated IAS 7 cash bridge and zero inventory', () => {
  const pkg = computeFinancialPackage(
    AETHERCLOUD_SAMPLE.lines,
    AETHERCLOUD_SAMPLE.adjustments,
    AETHERCLOUD_SAMPLE.openingBalances,
    AETHERCLOUD_SAMPLE.metadata
  );

  assert.equal(pkg.reconciliation.isBalanced, true);
  assert.equal(pkg.balanceSheet.isBalanced, true);
  assert.equal(pkg.cashFlow.mode, 'estimated_single_period');
  assert.equal(pkg.cashFlow.closingCash, pkg.balanceSheet.cashAndEquivalents);

  // Inventory turnover should gracefully return N/A instead of NaN/Infinity
  const invRatio = pkg.ratios.find((r) => r.id === 'inventory-turnover');
  assert.equal(invRatio?.formattedValue, 'N/A');
});

test('Marginal Costing & CVP Sensitivity responds accurately to price, cost, and volume changes', () => {
  const pkg = computeFinancialPackage(
    MERIDIAN_SAMPLE.lines,
    MERIDIAN_SAMPLE.adjustments,
    MERIDIAN_SAMPLE.openingBalances,
    MERIDIAN_SAMPLE.metadata
  );

  const baseline = pkg.marginalCosting;
  assert.ok(baseline.pvRatioPct !== null && baseline.pvRatioPct > 0);
  assert.ok(baseline.breakEvenSales !== null && baseline.breakEvenSales < baseline.sales);

  const sim = computeCVPSensitivity(baseline, {
    sellingPriceDeltaPct: 10,
    variableCostDeltaPct: 0,
    fixedCostDeltaPct: 0,
    salesVolumeDeltaPct: 0,
    targetProfit: 1200000,
    unitPrice: 250,
  });

  // +10% price with zero cost increase must raise profit, raise P/V ratio, and lower BEP
  assert.ok(sim.profitDelta > 0);
  assert.ok((sim.pvRatioDelta ?? 0) > 0);
  assert.ok((sim.bepDelta ?? 0) < 0);
  assert.equal(sim.chartData.length, 7);
});

test('Edge cases: empty trial balance and zero-debt/zero-revenue inputs never produce NaN or Infinity', () => {
  const emptyPkg = computeFinancialPackage(
    [],
    DEFAULT_ADJUSTMENTS,
    DEFAULT_OPENING_BALANCES,
    {
      companyName: 'Empty Co',
      reportingPeriod: 'FY26',
      currencySymbol: '$',
      currencyCode: 'USD',
      unitPrice: 0,
      targetProfit: 0,
    }
  );

  assert.equal(emptyPkg.reconciliation.isBalanced, false);
  for (const ratio of emptyPkg.ratios) {
    if (ratio.value !== null) {
      assert.equal(Number.isFinite(ratio.value), true);
    }
  }
  assert.equal(emptyPkg.altmanZ.zone, 'N/A');
});

test('extractTabularPdfText preserves table columns from digital Trial Balance PDFs for instant parsing', async () => {
  const { jsPDF } = await import('jspdf');
  const { default: autoTable } = await import('jspdf-autotable');
  const { extractTabularPdfText } = await import('./pdfExtractor');

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFontSize(13);
  doc.text('Himalaya Precision Exports Pvt Ltd', 40, 42);
  doc.setFontSize(10);
  doc.text('Trial Balance FY 2025-26 (INR)', 40, 58);

  autoTable(doc, {
    startY: 74,
    head: [['Code', 'Account Name', 'Debit', 'Credit']],
    body: [
      ['1010', 'Cash & Bank Balances', '350,000', '0'],
      ['1020', 'Trade Receivables', '220,000', '0'],
      ['1510', 'Plant & Machinery', '680,000', '0'],
      ['2010', 'Trade Payables', '0', '180,000'],
      ['3010', 'Share Capital', '0', '500,000'],
      ['4010', 'Export Sales Revenue', '0', '1,250,000'],
      ['5020', 'Direct Material Purchases', '470,000', '0'],
      ['6110', 'Salaries & Administration', '210,000', '0'],
      ['Total', 'Grand Total', '1,930,000', '1,930,000'],
    ],
  });

  const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
  const extracted = await extractTabularPdfText(pdfBytes);
  assert.equal(extracted.hasTextLayer, true);
  assert.equal(extracted.pageCount, 1);

  const parsed = parsePlainTextTrialBalance(extracted.text);
  assert.equal(parsed.lines.length, 8);
  assert.equal(parsed.detectedCurrencyCode, 'INR');
  const rec = computeReconciliation(parsed.lines);
  assert.equal(rec.isBalanced, true);
  assert.equal(rec.totalDebits, 1930000);
  assert.equal(rec.totalCredits, 1930000);
});

