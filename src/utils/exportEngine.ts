import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type {
  CompanyMetadata,
  ComputedFinancialPackage,
  ExecutiveCommentary,
  OpeningBalances,
  TrialBalanceLine,
  YearEndAdjustments,
} from '../types/financial';
import { formatCurrency, formatPct } from '../engine/numberParser';

function sanitizeSpreadsheetText(value: string): string {
  const s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function safeFileSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'finlens-report'
  );
}

// =============================================================================
// 1. MULTI-TAB EXCEL WORKBOOK WITH LIVE WORKING EXCEL FORMULAS (.xlsx)
// =============================================================================
export async function exportFormulaExcelWorkbook(params: {
  metadata: CompanyMetadata;
  lines: TrialBalanceLine[];
  adjustments: YearEndAdjustments;
  openingBalances: OpeningBalances;
  pkg: ComputedFinancialPackage;
}): Promise<void> {
  const { metadata, lines, adjustments, pkg } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FinLens AI';
  wb.created = new Date();

  const cleanSym = (metadata.currencySymbol || '$').trim();
  const excelSym = /[A-Za-z]$/.test(cleanSym) ? `${cleanSym} ` : cleanSym;
  const currencyFmt = `"${excelSym}"#,##0;("${excelSym}"#,##0);"-"`;
  const pctFmt = '0.0%';
  const ratioFmt = '0.00"x"';

  const navyFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };
  const subtotalFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1F5F9' },
  };
  const headerFont: Partial<ExcelJS.Font> = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  const boldFont: Partial<ExcelJS.Font> = { bold: true, color: { argb: 'FF0F172A' }, size: 10 };

  // ---------------------------------------------------------------------------
  // TAB 1: Trial Balance & Adjustments
  // ---------------------------------------------------------------------------
  const tbSheet = wb.addWorksheet('Trial_Balance');
  tbSheet.columns = [
    { header: 'Account Code', key: 'code', width: 14 },
    { header: 'Account Name', key: 'name', width: 38 },
    { header: 'Debit', key: 'debit', width: 16 },
    { header: 'Credit', key: 'credit', width: 16 },
    { header: 'IFRS Category', key: 'category', width: 26 },
    { header: 'Sub-Type', key: 'subType', width: 24 },
    { header: 'Cost Behavior', key: 'costBehavior', width: 16 },
  ];

  tbSheet.getRow(1).eachCell((cell) => {
    cell.fill = navyFill;
    cell.font = headerFont;
  });

  const tbStartRow = 2;
  lines.forEach((line) => {
    const row = tbSheet.addRow({
      code: sanitizeSpreadsheetText(line.accountCode),
      name: sanitizeSpreadsheetText(line.accountName),
      debit: line.debit,
      credit: line.credit,
      category: line.category,
      subType: line.subType,
      costBehavior: line.costBehavior,
    });
    row.getCell(3).numFmt = currencyFmt;
    row.getCell(4).numFmt = currencyFmt;
  });

  const tbEndRow = Math.max(tbStartRow, tbStartRow + lines.length - 1);
  const totalRowIdx = tbEndRow + 1;
  const totalRow = tbSheet.getRow(totalRowIdx);
  totalRow.getCell(2).value = 'TOTAL TRIAL BALANCE';
  totalRow.getCell(3).value = { formula: `SUM(C${tbStartRow}:C${tbEndRow})`, result: pkg.reconciliation.totalDebits };
  totalRow.getCell(4).value = { formula: `SUM(D${tbStartRow}:D${tbEndRow})`, result: pkg.reconciliation.totalCredits };
  totalRow.getCell(5).value = { formula: `C${totalRowIdx}-D${totalRowIdx}`, result: pkg.reconciliation.variance };
  totalRow.eachCell((cell) => {
    cell.fill = subtotalFill;
    cell.font = boldFont;
  });
  totalRow.getCell(3).numFmt = currencyFmt;
  totalRow.getCell(4).numFmt = currencyFmt;
  totalRow.getCell(5).numFmt = currencyFmt;

  // Adjustments block at fixed rows below TB
  const adjStart = totalRowIdx + 3;
  tbSheet.getCell(`A${adjStart}`).value = 'YEAR-END ADJUSTMENTS';
  tbSheet.getCell(`A${adjStart}`).font = { bold: true, size: 11, color: { argb: 'FF2563EB' } };

  const additionalDepValue = adjustments.useDepreciationRate
    ? Math.round(pkg.balanceSheet.grossFixedAssets * (adjustments.depreciationRatePct / 100) * 100) / 100
    : adjustments.additionalDepreciation;

  const adjEntries: Array<[string, number, string]> = [
    ['Closing Inventory', adjustments.closingInventory, currencyFmt],
    ['Additional Depreciation', additionalDepValue, currencyFmt],
    ['Accrued Expenses', adjustments.accruedExpenses, currencyFmt],
    ['Prepaid Expenses', adjustments.prepaidExpenses, currencyFmt],
    ['Unearned Revenue', adjustments.unearnedRevenue, currencyFmt],
    ['Bad Debt Provision', adjustments.badDebtProvision, currencyFmt],
    ['Corporate Tax Rate', adjustments.corporateTaxRatePct / 100, pctFmt],
    ['Annual Principal Repayment', adjustments.annualPrincipalRepayment, currencyFmt],
    ['Target Profit (CVP)', metadata.targetProfit, currencyFmt],
  ];

  const adjCell: Record<string, string> = {};
  adjEntries.forEach(([label, val, fmt], idx) => {
    const r = adjStart + 1 + idx;
    tbSheet.getCell(`B${r}`).value = label;
    tbSheet.getCell(`C${r}`).value = val;
    tbSheet.getCell(`C${r}`).numFmt = fmt;
    adjCell[label] = `Trial_Balance!$C$${r}`;
  });

  const tbCatRange = `Trial_Balance!$E$${tbStartRow}:$E$${tbEndRow}`;
  const tbSubRange = `Trial_Balance!$F$${tbStartRow}:$F$${tbEndRow}`;
  const tbDrRange = `Trial_Balance!$C$${tbStartRow}:$C$${tbEndRow}`;
  const tbCrRange = `Trial_Balance!$D$${tbStartRow}:$D$${tbEndRow}`;
  const tbBehRange = `Trial_Balance!$G$${tbStartRow}:$G$${tbEndRow}`;

  // ---------------------------------------------------------------------------
  // TAB 2: IFRS 18 Statement of Profit or Loss (Live Formulas)
  // ---------------------------------------------------------------------------
  const pnlSheet = wb.addWorksheet('IFRS18_Profit_Loss');
  pnlSheet.columns = [
    { header: 'IFRS 18 Line Item', key: 'label', width: 48 },
    { header: 'Amount', key: 'amount', width: 18 },
    { header: '% of Revenue', key: 'pct', width: 15 },
    { header: 'Standard Reference', key: 'ref', width: 24 },
  ];
  pnlSheet.getRow(1).eachCell((c) => {
    c.fill = navyFill;
    c.font = headerFont;
  });

  const pnlRows: Array<{
    row: number;
    label: string;
    formula: string;
    result: number;
    ref: string;
    bold?: boolean;
  }> = [
    {
      row: 2,
      label: 'Revenue from Operations (Net of Unearned)',
      formula: `SUMIFS(${tbCrRange},${tbCatRange},"Revenue",${tbSubRange},"operating_revenue")-SUMIFS(${tbDrRange},${tbCatRange},"Revenue",${tbSubRange},"operating_revenue")-${adjCell['Unearned Revenue']}`,
      result: pkg.incomeStatement.revenueFromOperations,
      ref: 'IFRS 18.52 (Operating)',
      bold: true,
    },
    {
      row: 3,
      label: 'Opening Inventory',
      formula: `SUMIFS(${tbDrRange},${tbCatRange},"Direct Costs / COGS",${tbSubRange},"opening_inventory")`,
      result: pkg.incomeStatement.openingInventory,
      ref: 'Operating',
    },
    {
      row: 4,
      label: 'Purchases & Direct Costs',
      formula: `SUMIFS(${tbDrRange},${tbCatRange},"Direct Costs / COGS",${tbSubRange},"<>opening_inventory")-SUMIFS(${tbCrRange},${tbCatRange},"Direct Costs / COGS",${tbSubRange},"<>opening_inventory")`,
      result: pkg.incomeStatement.purchasesAndDirectCosts,
      ref: 'Operating',
    },
    {
      row: 5,
      label: 'Less: Closing Inventory',
      formula: `-${adjCell['Closing Inventory']}`,
      result: -pkg.incomeStatement.closingInventory,
      ref: 'Adjustment',
    },
    {
      row: 6,
      label: 'Cost of Sales (COGS)',
      formula: 'SUM(B3:B5)',
      result: pkg.incomeStatement.cogs,
      ref: 'Operating',
      bold: true,
    },
    {
      row: 7,
      label: 'Gross Profit',
      formula: 'B2-B6',
      result: pkg.incomeStatement.grossProfit,
      ref: 'Operating Subtotal',
      bold: true,
    },
    {
      row: 8,
      label: 'Indirect Operating Expenses (excl. D&A)',
      formula: `SUMIFS(${tbDrRange},${tbCatRange},"Indirect Operating Expenses",${tbSubRange},"<>depreciation_amortization")-SUMIFS(${tbCrRange},${tbCatRange},"Indirect Operating Expenses",${tbSubRange},"<>depreciation_amortization")+${adjCell['Accrued Expenses']}-${adjCell['Prepaid Expenses']}+${adjCell['Bad Debt Provision']}`,
      result: pkg.incomeStatement.operatingExpensesExclDep,
      ref: 'Operating',
    },
    {
      row: 9,
      label: 'EBITDA (Management-Defined Performance Measure)',
      formula: 'B7-B8',
      result: pkg.incomeStatement.ebitda,
      ref: 'IFRS 18 MPM',
      bold: true,
    },
    {
      row: 10,
      label: 'Depreciation & Amortization',
      formula: `SUMIFS(${tbDrRange},${tbCatRange},"Indirect Operating Expenses",${tbSubRange},"depreciation_amortization")+${adjCell['Additional Depreciation']}`,
      result: pkg.incomeStatement.depreciationAndAmortization,
      ref: 'Operating',
    },
    {
      row: 11,
      label: 'Operating Profit or Loss',
      formula: 'B9-B10',
      result: pkg.incomeStatement.operatingProfit,
      ref: 'IFRS 18 Mandatory Subtotal',
      bold: true,
    },
    {
      row: 12,
      label: 'Investment & Other Investing Income',
      formula: `SUMIFS(${tbCrRange},${tbCatRange},"Revenue",${tbSubRange},"other_income")-SUMIFS(${tbDrRange},${tbCatRange},"Revenue",${tbSubRange},"other_income")`,
      result: pkg.incomeStatement.investingIncome,
      ref: 'IFRS 18.53 (Investing)',
    },
    {
      row: 13,
      label: 'Profit or Loss before Financing and Income Taxes (EBIT)',
      formula: 'B11+B12',
      result: pkg.incomeStatement.profitBeforeFinancingAndTax,
      ref: 'IFRS 18 Mandatory Subtotal',
      bold: true,
    },
    {
      row: 14,
      label: 'Finance Costs',
      formula: `SUMIF(${tbCatRange},"Finance Costs",${tbDrRange})-SUMIF(${tbCatRange},"Finance Costs",${tbCrRange})`,
      result: pkg.incomeStatement.financeCosts,
      ref: 'IFRS 18.60 (Financing)',
    },
    {
      row: 15,
      label: 'Profit or Loss before Income Taxes (EBT)',
      formula: 'B13-B14',
      result: pkg.incomeStatement.ebt,
      ref: 'Pre-Tax Subtotal',
      bold: true,
    },
    {
      row: 16,
      label: 'Income Tax Expense',
      formula: `MAX(0,B15*${adjCell['Corporate Tax Rate']})`,
      result: pkg.incomeStatement.taxExpense,
      ref: 'IFRS 18.67 (Income Taxes)',
    },
    {
      row: 17,
      label: 'Profit or Loss for the Period (Net Profit)',
      formula: 'B15-B16',
      result: pkg.incomeStatement.netProfit,
      ref: 'IFRS 18.69',
      bold: true,
    },
  ];

  pnlRows.forEach((item) => {
    const r = pnlSheet.getRow(item.row);
    r.getCell(1).value = item.label;
    r.getCell(2).value = { formula: item.formula, result: item.result };
    r.getCell(3).value = {
      formula: `IFERROR(B${item.row}/$B$2,0)`,
      result: pkg.incomeStatement.revenueFromOperations ? item.result / pkg.incomeStatement.revenueFromOperations : 0,
    };
    r.getCell(4).value = item.ref;
    r.getCell(2).numFmt = currencyFmt;
    r.getCell(3).numFmt = pctFmt;
    if (item.bold) {
      r.eachCell((c) => {
        c.fill = subtotalFill;
        c.font = boldFont;
      });
    }
  });

  // ---------------------------------------------------------------------------
  // TAB 3: Balance Sheet (Live Formulas Linked to TB & IFRS 18 P&L)
  // ---------------------------------------------------------------------------
  const bsSheet = wb.addWorksheet('Balance_Sheet');
  bsSheet.columns = [
    { header: 'Statement of Financial Position (IFRS 18)', key: 'label', width: 46 },
    { header: 'Amount', key: 'amount', width: 18 },
    { header: '% of Assets', key: 'pct', width: 15 },
  ];
  bsSheet.getRow(1).eachCell((c) => {
    c.fill = navyFill;
    c.font = headerFont;
  });

  const bsRows: Array<{ row: number; label: string; formula: string; result: number; bold?: boolean }> = [
    { row: 2, label: 'Property, Plant & Equipment (Gross)', formula: `SUMIFS(${tbDrRange},${tbCatRange},"Non-Current Assets",${tbSubRange},"fixed_asset_gross")-SUMIFS(${tbCrRange},${tbCatRange},"Non-Current Assets",${tbSubRange},"fixed_asset_gross")`, result: pkg.balanceSheet.grossFixedAssets },
    { row: 3, label: 'Less: Accumulated Depreciation', formula: `-(SUMIFS(${tbCrRange},${tbCatRange},"Non-Current Assets",${tbSubRange},"accumulated_depreciation")+${adjCell['Additional Depreciation']})`, result: -pkg.balanceSheet.accumulatedDepreciation },
    { row: 4, label: 'Intangible & Other Non-Current Assets', formula: `SUMIFS(${tbDrRange},${tbCatRange},"Non-Current Assets",${tbSubRange},"intangible_other_nca")-SUMIFS(${tbCrRange},${tbCatRange},"Non-Current Assets",${tbSubRange},"intangible_other_nca")`, result: pkg.balanceSheet.otherNonCurrentAssets },
    { row: 5, label: 'Total Non-Current Assets', formula: 'SUM(B2:B4)', result: pkg.balanceSheet.totalNonCurrentAssets, bold: true },
    { row: 6, label: 'Inventories (Closing)', formula: adjCell['Closing Inventory'], result: pkg.balanceSheet.closingInventory },
    { row: 7, label: 'Trade Receivables (Net of Loss Allowance)', formula: `SUMIFS(${tbDrRange},${tbCatRange},"Current Assets",${tbSubRange},"trade_receivables")-SUMIFS(${tbCrRange},${tbCatRange},"Current Assets",${tbSubRange},"trade_receivables")-${adjCell['Bad Debt Provision']}`, result: pkg.balanceSheet.netReceivables },
    { row: 8, label: 'Prepayments & Other Current Assets', formula: `SUMIFS(${tbDrRange},${tbCatRange},"Current Assets",${tbSubRange},"<>cash_and_equivalents",${tbSubRange},"<>trade_receivables")-SUMIFS(${tbCrRange},${tbCatRange},"Current Assets",${tbSubRange},"<>cash_and_equivalents",${tbSubRange},"<>trade_receivables")+${adjCell['Prepaid Expenses']}`, result: pkg.balanceSheet.prepaidExpenses + pkg.balanceSheet.otherCurrentAssets },
    { row: 9, label: 'Cash and Cash Equivalents', formula: `SUMIFS(${tbDrRange},${tbCatRange},"Current Assets",${tbSubRange},"cash_and_equivalents")-SUMIFS(${tbCrRange},${tbCatRange},"Current Assets",${tbSubRange},"cash_and_equivalents")`, result: pkg.balanceSheet.cashAndEquivalents },
    { row: 10, label: 'Total Current Assets', formula: 'SUM(B6:B9)', result: pkg.balanceSheet.totalCurrentAssets, bold: true },
    { row: 11, label: 'TOTAL ASSETS', formula: 'B5+B10', result: pkg.balanceSheet.totalAssets, bold: true },

    { row: 13, label: 'Share Capital', formula: `SUMIFS(${tbCrRange},${tbCatRange},"Equity",${tbSubRange},"share_capital")-SUMIFS(${tbDrRange},${tbCatRange},"Equity",${tbSubRange},"share_capital")`, result: pkg.balanceSheet.shareCapital },
    { row: 14, label: 'Reserves & Opening Retained Earnings', formula: `SUMIFS(${tbCrRange},${tbCatRange},"Equity",${tbSubRange},"retained_earnings")-SUMIFS(${tbDrRange},${tbCatRange},"Equity",${tbSubRange},"retained_earnings")`, result: pkg.balanceSheet.reservesAndRetainedEarnings },
    { row: 15, label: 'Current Period Profit or Loss', formula: 'IFRS18_Profit_Loss!B17', result: pkg.balanceSheet.currentYearNetProfit },
    { row: 16, label: 'Less: Dividends / Drawings', formula: `-(SUMIFS(${tbDrRange},${tbCatRange},"Equity",${tbSubRange},"drawings_dividends")-SUMIFS(${tbCrRange},${tbCatRange},"Equity",${tbSubRange},"drawings_dividends"))`, result: -pkg.balanceSheet.lessDrawingsDividends },
    { row: 17, label: 'Total Equity Attributable to Owners', formula: 'SUM(B13:B16)', result: pkg.balanceSheet.totalShareholdersFunds, bold: true },
    { row: 18, label: 'Total Non-Current Liabilities', formula: `SUMIF(${tbCatRange},"Non-Current Liabilities",${tbCrRange})-SUMIF(${tbCatRange},"Non-Current Liabilities",${tbDrRange})`, result: pkg.balanceSheet.totalNonCurrentLiabilities, bold: true },
    { row: 19, label: 'Trade and Other Payables', formula: `SUMIFS(${tbCrRange},${tbCatRange},"Current Liabilities",${tbSubRange},"trade_payables")-SUMIFS(${tbDrRange},${tbCatRange},"Current Liabilities",${tbSubRange},"trade_payables")`, result: pkg.balanceSheet.tradePayables },
    { row: 20, label: 'Short-Term Borrowings / Facilities', formula: `SUMIFS(${tbCrRange},${tbCatRange},"Current Liabilities",${tbSubRange},"short_term_debt")-SUMIFS(${tbDrRange},${tbCatRange},"Current Liabilities",${tbSubRange},"short_term_debt")`, result: pkg.balanceSheet.shortTermDebt },
    { row: 21, label: 'Accrued, Contract, Tax & Other Current Liabilities', formula: `SUMIFS(${tbCrRange},${tbCatRange},"Current Liabilities",${tbSubRange},"<>trade_payables",${tbSubRange},"<>short_term_debt")-SUMIFS(${tbDrRange},${tbCatRange},"Current Liabilities",${tbSubRange},"<>trade_payables",${tbSubRange},"<>short_term_debt")+${adjCell['Accrued Expenses']}+${adjCell['Unearned Revenue']}+IFRS18_Profit_Loss!B16`, result: pkg.balanceSheet.accruedExpenses + pkg.balanceSheet.unearnedRevenue + pkg.balanceSheet.taxPayable + pkg.balanceSheet.otherCurrentLiabilities },
    { row: 22, label: 'Total Current Liabilities', formula: 'SUM(B19:B21)', result: pkg.balanceSheet.totalCurrentLiabilities, bold: true },
    { row: 23, label: 'TOTAL EQUITY & LIABILITIES', formula: 'B17+B18+B22', result: pkg.balanceSheet.totalEquityAndLiabilities, bold: true },
    { row: 24, label: 'Balance Check (Assets - Equity & Liabilities)', formula: 'B11-B23', result: pkg.balanceSheet.balanceDifference, bold: true },
  ];

  bsRows.forEach((item) => {
    const r = bsSheet.getRow(item.row);
    r.getCell(1).value = item.label;
    r.getCell(2).value = { formula: item.formula, result: item.result };
    r.getCell(3).value = {
      formula: `IFERROR(B${item.row}/$B$11,0)`,
      result: pkg.balanceSheet.totalAssets ? item.result / pkg.balanceSheet.totalAssets : 0,
    };
    r.getCell(2).numFmt = currencyFmt;
    r.getCell(3).numFmt = pctFmt;
    if (item.bold) {
      r.eachCell((c) => {
        c.fill = subtotalFill;
        c.font = boldFont;
      });
    }
  });

  // ---------------------------------------------------------------------------
  // TAB 4: IAS 7 Cash Flow Statement
  // ---------------------------------------------------------------------------
  const cfSheet = wb.addWorksheet('IAS7_Cash_Flow');
  cfSheet.columns = [
    { header: 'Statement of Cash Flows (IAS 7 as amended by IFRS 18)', key: 'label', width: 52 },
    { header: 'Amount', key: 'amount', width: 18 },
  ];
  cfSheet.getRow(1).eachCell((c) => {
    c.fill = navyFill;
    c.font = headerFont;
  });

  let cfRowIdx = 2;
  const appendCFSection = (title: string, items: typeof pkg.cashFlow.operatingActivities) => {
    const h = cfSheet.getRow(cfRowIdx++);
    h.getCell(1).value = title;
    h.getCell(1).font = { bold: true, color: { argb: 'FF2563EB' } };
    const startR = cfRowIdx;
    items.forEach((item, idx) => {
      const r = cfSheet.getRow(cfRowIdx++);
      r.getCell(1).value = item.label;
      if (item.isSubtotal && idx === items.length - 1) {
        // Formula sums the non-subtotal lines in section or matches computed value
        r.getCell(2).value = item.amount;
        r.eachCell((c) => {
          c.fill = subtotalFill;
          c.font = boldFont;
        });
      } else {
        r.getCell(2).value = item.amount;
      }
      r.getCell(2).numFmt = currencyFmt;
    });
    return { startR, subtotalRow: cfRowIdx - 1 };
  };

  const opBlock = appendCFSection('Operating Activities (Indirect Method)', pkg.cashFlow.operatingActivities);
  cfRowIdx++;
  const invBlock = appendCFSection('Investing Activities', pkg.cashFlow.investingActivities);
  cfRowIdx++;
  const finBlock = appendCFSection('Financing Activities', pkg.cashFlow.financingActivities);
  cfRowIdx++;

  const netChangeRow = cfRowIdx++;
  cfSheet.getRow(netChangeRow).getCell(1).value = 'Net Increase / (Decrease) in Cash & Equivalents';
  cfSheet.getRow(netChangeRow).getCell(2).value = {
    formula: `B${opBlock.subtotalRow}+B${invBlock.subtotalRow}+B${finBlock.subtotalRow}`,
    result: pkg.cashFlow.netChangeInCash,
  };
  cfSheet.getRow(netChangeRow).getCell(2).numFmt = currencyFmt;
  cfSheet.getRow(netChangeRow).font = boldFont;

  const openCashRow = cfRowIdx++;
  cfSheet.getRow(openCashRow).getCell(1).value = 'Opening Cash and Cash Equivalents';
  cfSheet.getRow(openCashRow).getCell(2).value = pkg.cashFlow.openingCash;
  cfSheet.getRow(openCashRow).getCell(2).numFmt = currencyFmt;

  const closeCashRow = cfRowIdx++;
  cfSheet.getRow(closeCashRow).getCell(1).value = 'Closing Cash and Cash Equivalents';
  cfSheet.getRow(closeCashRow).getCell(2).value = {
    formula: `B${openCashRow}+B${netChangeRow}`,
    result: pkg.cashFlow.closingCash,
  };
  cfSheet.getRow(closeCashRow).getCell(2).numFmt = currencyFmt;
  cfSheet.getRow(closeCashRow).eachCell((c) => {
    c.fill = subtotalFill;
    c.font = boldFont;
  });

  // ---------------------------------------------------------------------------
  // TAB 5: Fund Flow Statement
  // ---------------------------------------------------------------------------
  const ffSheet = wb.addWorksheet('Fund_Flow');
  ffSheet.columns = [
    { header: 'Working Capital Item', key: 'item', width: 38 },
    { header: 'Opening', key: 'opening', width: 16 },
    { header: 'Closing', key: 'closing', width: 16 },
    { header: 'Increase in WC', key: 'inc', width: 16 },
    { header: 'Decrease in WC', key: 'dec', width: 16 },
  ];
  ffSheet.getRow(1).eachCell((c) => {
    c.fill = navyFill;
    c.font = headerFont;
  });

  pkg.fundFlow.workingCapitalSchedule.forEach((wc, idx) => {
    const rIdx = idx + 2;
    const r = ffSheet.getRow(rIdx);
    r.getCell(1).value = `${wc.item} (${wc.group})`;
    r.getCell(2).value = wc.opening;
    r.getCell(3).value = wc.closing;
    if (wc.group === 'Current Assets') {
      r.getCell(4).value = { formula: `MAX(0,C${rIdx}-B${rIdx})`, result: wc.increaseInWC };
      r.getCell(5).value = { formula: `MAX(0,B${rIdx}-C${rIdx})`, result: wc.decreaseInWC };
    } else {
      r.getCell(4).value = { formula: `MAX(0,B${rIdx}-C${rIdx})`, result: wc.increaseInWC };
      r.getCell(5).value = { formula: `MAX(0,C${rIdx}-B${rIdx})`, result: wc.decreaseInWC };
    }
    [2, 3, 4, 5].forEach((c) => (r.getCell(c).numFmt = currencyFmt));
  });

  const ffEnd = pkg.fundFlow.workingCapitalSchedule.length + 1;
  const ffSumRow = ffEnd + 1;
  ffSheet.getRow(ffSumRow).getCell(1).value = 'Net Change in Working Capital';
  ffSheet.getRow(ffSumRow).getCell(4).value = { formula: `SUM(D2:D${ffEnd})`, result: pkg.fundFlow.workingCapitalSchedule.reduce((s, x) => s + x.increaseInWC, 0) };
  ffSheet.getRow(ffSumRow).getCell(5).value = { formula: `SUM(E2:E${ffEnd})`, result: pkg.fundFlow.workingCapitalSchedule.reduce((s, x) => s + x.decreaseInWC, 0) };
  ffSheet.getRow(ffSumRow).eachCell((c) => {
    c.fill = subtotalFill;
    c.font = boldFont;
  });
  ffSheet.getRow(ffSumRow).getCell(4).numFmt = currencyFmt;
  ffSheet.getRow(ffSumRow).getCell(5).numFmt = currencyFmt;

  // ---------------------------------------------------------------------------
  // TAB 6: Ratio Analysis (Live Formulas linked to P&L & Balance Sheet)
  // ---------------------------------------------------------------------------
  const ratioSheet = wb.addWorksheet('Ratio_Analysis');
  ratioSheet.columns = [
    { header: 'Category', key: 'cat', width: 16 },
    { header: 'Financial Ratio', key: 'name', width: 32 },
    { header: 'Formula', key: 'formula', width: 42 },
    { header: 'Computed Value', key: 'value', width: 16 },
    { header: 'Health', key: 'health', width: 12 },
    { header: 'Analyst Interpretation', key: 'interp', width: 55 },
  ];
  ratioSheet.getRow(1).eachCell((c) => {
    c.fill = navyFill;
    c.font = headerFont;
  });

  const excelRatioFormulas: Record<string, { formula: string; fmt: string }> = {
    'current-ratio': { formula: 'IFERROR(Balance_Sheet!B10/Balance_Sheet!B22,0)', fmt: ratioFmt },
    'quick-ratio': { formula: 'IFERROR((Balance_Sheet!B10-Balance_Sheet!B6)/Balance_Sheet!B22,0)', fmt: ratioFmt },
    'cash-ratio': { formula: 'IFERROR(Balance_Sheet!B9/Balance_Sheet!B22,0)', fmt: ratioFmt },
    'net-working-capital': { formula: 'Balance_Sheet!B10-Balance_Sheet!B22', fmt: currencyFmt },
    'gross-margin': { formula: 'IFERROR(IFRS18_Profit_Loss!B7/IFRS18_Profit_Loss!B2,0)', fmt: pctFmt },
    'ebitda-margin': { formula: 'IFERROR(IFRS18_Profit_Loss!B9/IFRS18_Profit_Loss!B2,0)', fmt: pctFmt },
    'operating-margin': { formula: 'IFERROR(IFRS18_Profit_Loss!B11/IFRS18_Profit_Loss!B2,0)', fmt: pctFmt },
    'net-margin': { formula: 'IFERROR(IFRS18_Profit_Loss!B17/IFRS18_Profit_Loss!B2,0)', fmt: pctFmt },
    roe: { formula: 'IFERROR(IFRS18_Profit_Loss!B17/Balance_Sheet!B17,0)', fmt: pctFmt },
    roa: { formula: 'IFERROR(IFRS18_Profit_Loss!B17/Balance_Sheet!B11,0)', fmt: pctFmt },
    roce: { formula: 'IFERROR(IFRS18_Profit_Loss!B13/(Balance_Sheet!B11-Balance_Sheet!B22),0)', fmt: pctFmt },
    'debt-to-equity': { formula: 'IFERROR((Balance_Sheet!B18+Balance_Sheet!B20)/Balance_Sheet!B17,0)', fmt: ratioFmt },
    'debt-to-assets': { formula: 'IFERROR((Balance_Sheet!B18+Balance_Sheet!B22)/Balance_Sheet!B11,0)', fmt: pctFmt },
    'proprietary-ratio': { formula: 'IFERROR(Balance_Sheet!B17/Balance_Sheet!B11,0)', fmt: pctFmt },
    'interest-coverage': { formula: 'IFERROR(IFRS18_Profit_Loss!B13/IFRS18_Profit_Loss!B14,0)', fmt: ratioFmt },
    'fixed-asset-turnover': { formula: 'IFERROR(IFRS18_Profit_Loss!B2/(Balance_Sheet!B2+Balance_Sheet!B3),0)', fmt: ratioFmt },
    'total-asset-turnover': { formula: 'IFERROR(IFRS18_Profit_Loss!B2/Balance_Sheet!B11,0)', fmt: ratioFmt },
  };

  pkg.ratios.forEach((ratio, idx) => {
    const r = ratioSheet.getRow(idx + 2);
    r.getCell(1).value = ratio.category;
    r.getCell(2).value = ratio.name;
    r.getCell(3).value = ratio.formula;
    const mapped = excelRatioFormulas[ratio.id];
    if (mapped && ratio.value !== null) {
      const numericResult = ratio.unit === '%' && ratio.id !== 'debt-to-assets' ? ratio.value / 100 : ratio.value;
      r.getCell(4).value = { formula: mapped.formula, result: numericResult };
      r.getCell(4).numFmt = mapped.fmt;
    } else {
      r.getCell(4).value = ratio.formattedValue;
    }
    r.getCell(5).value = ratio.health;
    r.getCell(6).value = ratio.interpretation;
  });

  // ---------------------------------------------------------------------------
  // TAB 7: Marginal Costing & CVP (Live Formulas)
  // ---------------------------------------------------------------------------
  const cvpSheet = wb.addWorksheet('Marginal_Costing_CVP');
  cvpSheet.columns = [
    { header: 'Marginal Costing & CVP Metric', key: 'metric', width: 42 },
    { header: 'Value', key: 'value', width: 20 },
  ];
  cvpSheet.getRow(1).eachCell((c) => {
    c.fill = navyFill;
    c.font = headerFont;
  });

  const cvpRows: Array<{ row: number; label: string; formula: string; result: number; fmt: string; bold?: boolean }> = [
    { row: 2, label: 'Total Revenue (Sales)', formula: 'IFRS18_Profit_Loss!B2+IFRS18_Profit_Loss!B12', result: pkg.marginalCosting.sales, fmt: currencyFmt, bold: true },
    { row: 3, label: 'Less: Total Variable Costs', formula: `SUMIF(${tbBehRange},"Variable",${tbDrRange})-SUMIF(${tbBehRange},"Variable",${tbCrRange})+0.5*SUMIF(${tbBehRange},"Semi-Variable",${tbDrRange})-${adjCell['Closing Inventory']}`, result: pkg.marginalCosting.variableCosts, fmt: currencyFmt },
    { row: 4, label: 'Contribution Margin', formula: 'B2-B3', result: pkg.marginalCosting.contributionMargin, fmt: currencyFmt, bold: true },
    { row: 5, label: 'Less: Total Fixed Costs', formula: `SUMIF(${tbBehRange},"Fixed",${tbDrRange})-SUMIF(${tbBehRange},"Fixed",${tbCrRange})+0.5*SUMIF(${tbBehRange},"Semi-Variable",${tbDrRange})+${adjCell['Additional Depreciation']}+${adjCell['Accrued Expenses']}-${adjCell['Prepaid Expenses']}+${adjCell['Bad Debt Provision']}`, result: pkg.marginalCosting.fixedCosts, fmt: currencyFmt },
    { row: 6, label: 'Pre-Tax Profit (EBT)', formula: 'B4-B5', result: pkg.marginalCosting.profit, fmt: currencyFmt, bold: true },
    { row: 8, label: 'Profit-Volume (P/V) Ratio', formula: 'IFERROR(B4/B2,0)', result: (pkg.marginalCosting.pvRatioPct ?? 0) / 100, fmt: pctFmt, bold: true },
    { row: 9, label: 'Break-Even Point (Sales Value)', formula: 'IFERROR(B5/B8,0)', result: pkg.marginalCosting.breakEvenSales ?? 0, fmt: currencyFmt, bold: true },
    { row: 10, label: 'Margin of Safety (Value)', formula: 'B2-B9', result: pkg.marginalCosting.marginOfSafetyValue ?? 0, fmt: currencyFmt },
    { row: 11, label: 'Margin of Safety (%)', formula: 'IFERROR(B10/B2,0)', result: (pkg.marginalCosting.marginOfSafetyPct ?? 0) / 100, fmt: pctFmt },
    { row: 12, label: 'Target Profit Input', formula: adjCell['Target Profit (CVP)'], result: metadata.targetProfit, fmt: currencyFmt },
    { row: 13, label: 'Sales Required for Target Profit', formula: 'IFERROR((B5+B12)/B8,0)', result: pkg.marginalCosting.salesForTargetProfit ?? 0, fmt: currencyFmt, bold: true },
  ];

  cvpRows.forEach((item) => {
    const r = cvpSheet.getRow(item.row);
    r.getCell(1).value = item.label;
    r.getCell(2).value = { formula: item.formula, result: item.result };
    r.getCell(2).numFmt = item.fmt;
    if (item.bold) {
      r.eachCell((c) => {
        c.fill = subtotalFill;
        c.font = boldFont;
      });
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, `${safeFileSlug(metadata.companyName)}-financial-model.xlsx`);
}

// =============================================================================
// 2. FORMATTED EXECUTIVE PDF REPORT (.pdf) — IFRS 18 & IAS 7 COMPLIANT
// =============================================================================
export function exportExecutivePdfReport(params: {
  metadata: CompanyMetadata;
  pkg: ComputedFinancialPackage;
  commentary: ExecutiveCommentary | null;
}): void {
  const { metadata, pkg, commentary } = params;
  const sym = metadata.currencySymbol;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 88, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('FinLens AI — Executive Financial Report', 40, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`${metadata.companyName}  |  ${metadata.reportingPeriod}`, 40, 56);
  doc.setTextColor(148, 163, 184);
  doc.setFontSize(8.5);
  doc.text(
    `Prepared in conformity with IFRS 18 & IAS 7 (Amended)  ·  Currency: ${metadata.currencyCode} (${sym})  ·  Generated ${new Date().toLocaleDateString()}`,
    40,
    73
  );

  let y = 108;

  const sectionTitle = (title: string) => {
    if (y > 700) {
      doc.addPage();
      y = 48;
    }
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(title, 40, y);
    y += 8;
  };

  // 1. IFRS 18 Statement of Profit or Loss
  sectionTitle('1. Statement of Profit or Loss (IFRS 18)');
  autoTable(doc, {
    startY: y,
    margin: { left: 40, right: 40 },
    head: [['Line Item / IFRS 18 Category', `Amount (${sym})`, '% of Rev', 'Reference']],
    body: pkg.incomeStatement.lines.map((l) =>
      l.isCategoryHeader
        ? [l.label, '', '', l.ifrsTag ?? '']
        : [
            `${'  '.repeat(l.indent ?? 0)}${l.label}`,
            formatCurrency(l.amount, sym, { accountingNegative: true }),
            formatPct(l.pctOfBase),
            l.ifrsTag ?? '',
          ]
    ),
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    columnStyles: {
      1: { halign: 'right', font: 'courier' },
      2: { halign: 'right', font: 'courier' },
    },
    didParseCell: (data) => {
      const line = pkg.incomeStatement.lines[data.row.index];
      if (data.section === 'body' && line) {
        if (line.isCategoryHeader) {
          data.cell.styles.fillColor = [239, 246, 255];
          data.cell.styles.textColor = [37, 99, 235];
          data.cell.styles.fontStyle = 'bold';
        } else if (line.isTotal || line.isSubtotal) {
          data.cell.styles.fillColor = [241, 245, 249];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;

  // 2. Statement of Financial Position
  sectionTitle('2. Statement of Financial Position (Balance Sheet — IFRS 18)');
  const bsCombined = [
    ['ASSETS', '', ''],
    ...pkg.balanceSheet.assetsLines.map((l) => [
      `${'  '.repeat(l.indent ?? 0)}${l.label}`,
      formatCurrency(l.amount, sym, { accountingNegative: true }),
      formatPct(l.pctOfBase),
    ]),
    ['EQUITY & LIABILITIES', '', ''],
    ...pkg.balanceSheet.equityAndLiabilitiesLines.map((l) => [
      `${'  '.repeat(l.indent ?? 0)}${l.label}`,
      formatCurrency(l.amount, sym, { accountingNegative: true }),
      formatPct(l.pctOfBase),
    ]),
  ];
  autoTable(doc, {
    startY: y,
    margin: { left: 40, right: 40 },
    head: [['Account Group', `Amount (${sym})`, '% of Assets']],
    body: bsCombined,
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    columnStyles: { 1: { halign: 'right', font: 'courier' }, 2: { halign: 'right', font: 'courier' } },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;

  // 3. Statement of Cash Flows (IAS 7 as amended by IFRS 18)
  sectionTitle('3. Statement of Cash Flows (IAS 7 — Indirect Method)');
  const cfRows = [
    ['Operating Activities', ''],
    ...pkg.cashFlow.operatingActivities.map((l) => [l.label, formatCurrency(l.amount, sym, { accountingNegative: true })]),
    ['Investing Activities', ''],
    ...pkg.cashFlow.investingActivities.map((l) => [l.label, formatCurrency(l.amount, sym, { accountingNegative: true })]),
    ['Financing Activities', ''],
    ...pkg.cashFlow.financingActivities.map((l) => [l.label, formatCurrency(l.amount, sym, { accountingNegative: true })]),
    ['Net Change in Cash & Equivalents', formatCurrency(pkg.cashFlow.netChangeInCash, sym, { accountingNegative: true })],
    ['Opening Cash and Cash Equivalents', formatCurrency(pkg.cashFlow.openingCash, sym, { accountingNegative: true })],
    ['Closing Cash and Cash Equivalents', formatCurrency(pkg.cashFlow.closingCash, sym, { accountingNegative: true })],
  ];
  autoTable(doc, {
    startY: y,
    margin: { left: 40, right: 40 },
    head: [['Cash Flow Line Item', `Amount (${sym})`]],
    body: cfRows,
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    columnStyles: { 1: { halign: 'right', font: 'courier' } },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;

  // 4. Financial Ratio Analysis Suite
  sectionTitle('4. Financial Ratio Analysis Suite');
  autoTable(doc, {
    startY: y,
    margin: { left: 40, right: 40 },
    head: [['Category', 'Ratio', 'Value', 'Health', 'Benchmark']],
    body: pkg.ratios.map((r) => [r.category, r.name, r.formattedValue, r.health, r.benchmark]),
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
    columnStyles: { 2: { halign: 'right', font: 'courier' } },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;

  // 5. Marginal Costing, DuPont & Altman Z'-Score
  sectionTitle('5. Marginal Costing (CVP), DuPont ROE & Altman Z\'-Score');
  autoTable(doc, {
    startY: y,
    margin: { left: 40, right: 40 },
    head: [['Analytical Metric', 'Computed Value']],
    body: [
      ['Contribution Margin', formatCurrency(pkg.marginalCosting.contributionMargin, sym)],
      ['Profit-Volume (P/V) Ratio', formatPct(pkg.marginalCosting.pvRatioPct)],
      ['Break-Even Point (Sales Value)', formatCurrency(pkg.marginalCosting.breakEvenSales, sym)],
      ['Margin of Safety', `${formatCurrency(pkg.marginalCosting.marginOfSafetyValue, sym)} (${formatPct(pkg.marginalCosting.marginOfSafetyPct)})`],
      ['DuPont 3-Step ROE', formatPct(pkg.duPont.roe3StepPct)],
      ['DuPont 5-Step ROE', formatPct(pkg.duPont.roe5StepPct)],
      ['Altman Z\'-Score', pkg.altmanZ.zScore !== null ? `${pkg.altmanZ.zScore.toFixed(2)} (${pkg.altmanZ.zone} Zone)` : 'N/A'],
    ],
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    columnStyles: { 1: { halign: 'right', font: 'courier' } },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;

  // 6. CFO Executive Commentary (if generated)
  if (commentary) {
    sectionTitle('6. CFO Executive Financial Commentary');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(37, 99, 235);
    const headlineLines = doc.splitTextToSize(commentary.headline, pageWidth - 80);
    doc.text(headlineLines, 40, y + 6);
    y += headlineLines.length * 13 + 10;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    const overviewLines = doc.splitTextToSize(commentary.executiveOverview, pageWidth - 80);
    doc.text(overviewLines, 40, y);
    y += overviewLines.length * 12 + 12;

    autoTable(doc, {
      startY: y,
      margin: { left: 40, right: 40 },
      head: [['Priority', 'Strategic Action', 'Expected Impact']],
      body: commentary.strategicRecommendations.map((r) => [r.priority, r.action, r.expectedImpact]),
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    });
  }

  doc.save(`${safeFileSlug(metadata.companyName)}-ifrs18-executive-report.pdf`);
}

// =============================================================================
// 3. FORMATTED MS WORD REPORT PACKAGE (.docx) — IFRS 18 & IAS 7 COMPLIANT
// =============================================================================
function makeDocxTable(headers: string[], rows: string[][], rightAlignCols: number[] = []): Table {
  const borderSpec = {
    style: BorderStyle.SINGLE,
    size: 4,
    color: 'E2E8F0',
  };

  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h, idx) =>
        new TableCell({
          shading: { type: ShadingType.CLEAR, fill: '0F172A' },
          margins: { top: 80, bottom: 80, left: 100, right: 100 },
          children: [
            new Paragraph({
              alignment: rightAlignCols.includes(idx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
              children: [new TextRun({ text: h, bold: true, color: 'FFFFFF', size: 18, font: 'Calibri' })],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map(
    (cells) =>
      new TableRow({
        children: cells.map(
          (val, idx) =>
            new TableCell({
              margins: { top: 65, bottom: 65, left: 100, right: 100 },
              children: [
                new Paragraph({
                  alignment: rightAlignCols.includes(idx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  children: [
                    new TextRun({
                      text: val,
                      size: 17,
                      font: rightAlignCols.includes(idx) ? 'Consolas' : 'Calibri',
                      color: '0F172A',
                    }),
                  ],
                }),
              ],
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: borderSpec,
      bottom: borderSpec,
      left: borderSpec,
      right: borderSpec,
      insideHorizontal: borderSpec,
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    rows: [headerRow, ...bodyRows],
  });
}

export async function exportWordReportPackage(params: {
  metadata: CompanyMetadata;
  pkg: ComputedFinancialPackage;
  commentary: ExecutiveCommentary | null;
}): Promise<void> {
  const { metadata, pkg, commentary } = params;
  const sym = metadata.currencySymbol;

  const heading = (text: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 280, after: 120 },
      children: [new TextRun({ text, bold: true, color: '0F172A', size: 26, font: 'Calibri' })],
    });

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      spacing: { after: 80 },
      children: [new TextRun({ text: 'FINLENS AI — EXECUTIVE FINANCIAL REPORT PACKAGE', bold: true, color: '2563EB', size: 20, font: 'Calibri' })],
    }),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 80 },
      children: [new TextRun({ text: metadata.companyName, bold: true, color: '0F172A', size: 42, font: 'Calibri' })],
    }),
    new Paragraph({
      spacing: { after: 240 },
      children: [
        new TextRun({
          text: `${metadata.reportingPeriod}  ·  IFRS 18 & IAS 7 (Amended) Compliant  ·  Reporting Currency: ${metadata.currencyCode} (${sym})`,
          color: '475569',
          size: 20,
          font: 'Calibri',
        }),
      ],
    }),

    // Section 1: IFRS 18 P&L
    heading('1. Statement of Profit or Loss (IFRS 18)'),
    makeDocxTable(
      ['Line Item / IFRS 18 Category', `Amount (${sym})`, '% of Rev', 'Standard Ref'],
      pkg.incomeStatement.lines.map((l) =>
        l.isCategoryHeader
          ? [l.label.toUpperCase(), '', '', l.ifrsTag ?? '']
          : [
              `${'  '.repeat(l.indent ?? 0)}${l.label}`,
              formatCurrency(l.amount, sym, { accountingNegative: true }),
              formatPct(l.pctOfBase),
              l.ifrsTag ?? '',
            ]
      ),
      [1, 2]
    ),

    // Section 2: Statement of Financial Position
    heading('2. Statement of Financial Position (Balance Sheet — IFRS 18)'),
    makeDocxTable(
      ['Assets', `Amount (${sym})`, '% of Assets'],
      pkg.balanceSheet.assetsLines.map((l) => [
        `${'  '.repeat(l.indent ?? 0)}${l.label}`,
        formatCurrency(l.amount, sym, { accountingNegative: true }),
        formatPct(l.pctOfBase),
      ]),
      [1, 2]
    ),
    new Paragraph({ spacing: { before: 140, after: 80 }, children: [new TextRun({ text: 'Equity and Liabilities', bold: true, size: 20, color: '0F172A' })] }),
    makeDocxTable(
      ['Equity & Liabilities', `Amount (${sym})`, '% of Assets'],
      pkg.balanceSheet.equityAndLiabilitiesLines.map((l) => [
        `${'  '.repeat(l.indent ?? 0)}${l.label}`,
        formatCurrency(l.amount, sym, { accountingNegative: true }),
        formatPct(l.pctOfBase),
      ]),
      [1, 2]
    ),

    // Section 3: IAS 7 Cash Flow Statement
    heading('3. Statement of Cash Flows (IAS 7 as Amended by IFRS 18)'),
    makeDocxTable(
      ['Cash Flow Activity', `Amount (${sym})`],
      [
        ['OPERATING ACTIVITIES (INDIRECT METHOD)', ''],
        ...pkg.cashFlow.operatingActivities.map((l) => [l.label, formatCurrency(l.amount, sym, { accountingNegative: true })]),
        ['INVESTING ACTIVITIES', ''],
        ...pkg.cashFlow.investingActivities.map((l) => [l.label, formatCurrency(l.amount, sym, { accountingNegative: true })]),
        ['FINANCING ACTIVITIES', ''],
        ...pkg.cashFlow.financingActivities.map((l) => [l.label, formatCurrency(l.amount, sym, { accountingNegative: true })]),
        ['Net Change in Cash & Equivalents', formatCurrency(pkg.cashFlow.netChangeInCash, sym, { accountingNegative: true })],
        ['Opening Cash and Cash Equivalents', formatCurrency(pkg.cashFlow.openingCash, sym, { accountingNegative: true })],
        ['Closing Cash and Cash Equivalents', formatCurrency(pkg.cashFlow.closingCash, sym, { accountingNegative: true })],
      ],
      [1]
    ),

    // Section 4: Fund Flow Statement
    heading('4. Fund Flow Statement & Working Capital Schedule'),
    makeDocxTable(
      ['Working Capital Item', 'Opening', 'Closing', 'Increase in WC', 'Decrease in WC'],
      pkg.fundFlow.workingCapitalSchedule.map((w) => [
        w.item,
        formatCurrency(w.opening, sym),
        formatCurrency(w.closing, sym),
        w.increaseInWC ? formatCurrency(w.increaseInWC, sym) : '-',
        w.decreaseInWC ? formatCurrency(w.decreaseInWC, sym) : '-',
      ]),
      [1, 2, 3, 4]
    ),

    // Section 5: Ratio Analysis
    heading('5. Comprehensive Financial Ratio Analysis'),
    makeDocxTable(
      ['Category', 'Ratio', 'Value', 'Health', 'Interpretation'],
      pkg.ratios.map((r) => [r.category, r.name, r.formattedValue, r.health, r.interpretation]),
      [2]
    ),

    // Section 6: Marginal Costing & Insights
    heading('6. Marginal Costing (CVP), DuPont ROE & Altman Z\'-Score'),
    makeDocxTable(
      ['Metric', 'Value'],
      [
        ['Total Revenue', formatCurrency(pkg.marginalCosting.sales, sym)],
        ['Total Variable Costs', formatCurrency(pkg.marginalCosting.variableCosts, sym)],
        ['Contribution Margin', formatCurrency(pkg.marginalCosting.contributionMargin, sym)],
        ['Total Fixed Costs', formatCurrency(pkg.marginalCosting.fixedCosts, sym)],
        ['Profit-Volume (P/V) Ratio', formatPct(pkg.marginalCosting.pvRatioPct)],
        ['Break-Even Point (Sales)', formatCurrency(pkg.marginalCosting.breakEvenSales, sym)],
        ['Margin of Safety', `${formatCurrency(pkg.marginalCosting.marginOfSafetyValue, sym)} (${formatPct(pkg.marginalCosting.marginOfSafetyPct)})`],
        ['DuPont 3-Step ROE', formatPct(pkg.duPont.roe3StepPct)],
        ['DuPont 5-Step ROE', formatPct(pkg.duPont.roe5StepPct)],
        ['Altman Z\'-Score', pkg.altmanZ.zScore !== null ? `${pkg.altmanZ.zScore.toFixed(2)} (${pkg.altmanZ.zone} Zone)` : 'N/A'],
      ],
      [1]
    ),
  ];

  if (commentary) {
    children.push(
      heading('7. CFO Executive Financial Commentary'),
      new Paragraph({
        spacing: { after: 100 },
        children: [new TextRun({ text: commentary.headline, bold: true, color: '2563EB', size: 22 })],
      }),
      new Paragraph({
        spacing: { after: 140 },
        children: [new TextRun({ text: commentary.executiveOverview, size: 20, color: '1E293B' })],
      }),
      new Paragraph({
        spacing: { before: 120, after: 60 },
        children: [new TextRun({ text: 'Key Financial Strengths', bold: true, size: 20, color: '0F172A' })],
      }),
      ...commentary.keyStrengths.map(
        (s) =>
          new Paragraph({
            bullet: { level: 0 },
            children: [new TextRun({ text: s, size: 19 })],
          })
      ),
      new Paragraph({
        spacing: { before: 120, after: 60 },
        children: [new TextRun({ text: 'Red Flags & Risk Areas', bold: true, size: 20, color: '0F172A' })],
      }),
      ...commentary.redFlagsAndRisks.map(
        (s) =>
          new Paragraph({
            bullet: { level: 0 },
            children: [new TextRun({ text: s, size: 19 })],
          })
      ),
      new Paragraph({
        spacing: { before: 140, after: 80 },
        children: [new TextRun({ text: 'Strategic Recommendations', bold: true, size: 20, color: '0F172A' })],
      }),
      makeDocxTable(
        ['Priority', 'Action', 'Expected Impact'],
        commentary.strategicRecommendations.map((r) => [r.priority, r.action, r.expectedImpact])
      )
    );
  }

  const doc = new Document({
    creator: 'FinLens AI',
    title: `${metadata.companyName} — Financial Report Package`,
    description: 'IFRS 18 & IAS 7 Financial Statements, Ratio Analysis, Marginal Costing & CFO Commentary',
    sections: [{ children }],
  });

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, `${safeFileSlug(metadata.companyName)}-ifrs18-report-package.docx`);
}

// =============================================================================
// 4. INDIVIDUAL STATEMENT CSV EXPORTS
// =============================================================================
function toCsv(rows: Array<Array<string | number | null | undefined>>): string {
  return rows
    .map((r) =>
      r
        .map((cell) => {
          const safe = sanitizeSpreadsheetText(cell === null || cell === undefined ? '' : String(cell));
          if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
            return `"${safe.replace(/"/g, '""')}"`;
          }
          return safe;
        })
        .join(',')
    )
    .join('\n');
}

export type CsvStatementKey =
  | 'trial_balance'
  | 'profit_loss'
  | 'balance_sheet'
  | 'cash_flow'
  | 'fund_flow'
  | 'ratios'
  | 'common_size';

export function exportStatementCsv(
  key: CsvStatementKey,
  metadata: CompanyMetadata,
  lines: TrialBalanceLine[],
  pkg: ComputedFinancialPackage
): void {
  const slug = safeFileSlug(metadata.companyName);
  let csv = '';

  switch (key) {
    case 'trial_balance':
      csv = toCsv([
        ['Account Code', 'Account Name', 'Debit', 'Credit', 'IFRS Category', 'Sub-Type', 'Cost Behavior'],
        ...lines.map((l) => [l.accountCode, l.accountName, l.debit, l.credit, l.category, l.subType, l.costBehavior]),
      ]);
      break;
    case 'profit_loss':
      csv = toCsv([
        ['IFRS 18 Line Item', 'Amount', '% of Revenue', 'Standard Reference'],
        ...pkg.incomeStatement.lines.map((l) => [
          l.label,
          l.isCategoryHeader ? '' : l.amount,
          l.pctOfBase !== null && l.pctOfBase !== undefined ? `${l.pctOfBase}%` : '',
          l.ifrsTag ?? '',
        ]),
      ]);
      break;
    case 'balance_sheet':
      csv = toCsv([
        ['Section', 'Line Item', 'Amount', '% of Assets'],
        ...pkg.balanceSheet.assetsLines.map((l) => ['Assets', l.label, l.amount, l.pctOfBase ?? '']),
        ...pkg.balanceSheet.equityAndLiabilitiesLines.map((l) => ['Equity & Liabilities', l.label, l.amount, l.pctOfBase ?? '']),
      ]);
      break;
    case 'cash_flow':
      csv = toCsv([
        ['IAS 7 Section', 'Line Item', 'Amount'],
        ...pkg.cashFlow.operatingActivities.map((l) => ['Operating', l.label, l.amount]),
        ...pkg.cashFlow.investingActivities.map((l) => ['Investing', l.label, l.amount]),
        ...pkg.cashFlow.financingActivities.map((l) => ['Financing', l.label, l.amount]),
        ['Summary', 'Net Change in Cash', pkg.cashFlow.netChangeInCash],
        ['Summary', 'Opening Cash', pkg.cashFlow.openingCash],
        ['Summary', 'Closing Cash', pkg.cashFlow.closingCash],
      ]);
      break;
    case 'fund_flow':
      csv = toCsv([
        ['Working Capital Item', 'Group', 'Opening', 'Closing', 'Increase in WC', 'Decrease in WC'],
        ...pkg.fundFlow.workingCapitalSchedule.map((w) => [w.item, w.group, w.opening, w.closing, w.increaseInWC, w.decreaseInWC]),
      ]);
      break;
    case 'ratios':
      csv = toCsv([
        ['Category', 'Ratio', 'Formula', 'Value', 'Health', 'Benchmark', 'Interpretation'],
        ...pkg.ratios.map((r) => [r.category, r.name, r.formula, r.formattedValue, r.health, r.benchmark, r.interpretation]),
      ]);
      break;
    case 'common_size':
      csv = toCsv([
        ['Statement', 'Line Item', 'Amount', 'Vertical %'],
        ...pkg.commonSizePnL.map((r) => ['IFRS 18 P&L (% of Rev)', r.label, r.amount, r.pct ?? '']),
        ...pkg.commonSizeBS.map((r) => ['Balance Sheet (% of Assets)', r.label, r.amount, r.pct ?? '']),
      ]);
      break;
  }

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, `${slug}-${key}.csv`);
}
