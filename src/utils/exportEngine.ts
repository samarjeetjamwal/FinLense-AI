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

/**
 * jsPDF built-in fonts (Helvetica/Courier) use WinAnsiEncoding (Latin-1).
 * Sanitize non-WinAnsi Unicode symbols (₹, ≥, ≤, –, —, ·, ×, ÷, −) so
 * numbers, headers, and benchmarks always render sharp and never garble.
 */
function pdfSafeText(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/€/g, 'EUR ')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[–—]/g, '-')
    .replace(/−/g, '-')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/·/g, '|')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/•/g, '-')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function pdfCurrencySymbol(metadata: CompanyMetadata): string {
  const code = (metadata.currencyCode || 'USD').toUpperCase();
  if (code === 'USD') return '$';
  if (code === 'GBP') return '£';
  if (code === 'INR') return 'INR';
  if (code === 'EUR') return 'EUR';
  if (code === 'KES') return 'KSh';
  if (code === 'AED') return 'AED';
  return pdfSafeText(metadata.currencySymbol || code);
}

function pdfAmt(amount: number | null | undefined, sym: string, accountingNegative = true): string {
  return pdfSafeText(formatCurrency(amount, sym, { accountingNegative }));
}

export function buildExecutivePdfDocument(params: {
  metadata: CompanyMetadata;
  pkg: ComputedFinancialPackage;
  commentary: ExecutiveCommentary | null;
}): jsPDF {
  const { metadata, pkg, commentary } = params;
  const pdfSym = pdfCurrencySymbol(metadata);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 595.28 pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 841.89 pt
  const marginX = 36;
  const contentWidth = pageWidth - marginX * 2; // ~523 pt

  const NAVY: [number, number, number] = [15, 23, 42];
  const INDIGO: [number, number, number] = [37, 99, 235];
  const SLATE_DARK: [number, number, number] = [30, 41, 59];
  const SLATE_MUTED: [number, number, number] = [100, 116, 139];
  const BORDER: [number, number, number] = [226, 232, 240];
  const ZEBRA: [number, number, number] = [248, 250, 252];
  const SUBTOTAL_BG: [number, number, number] = [241, 245, 249];
  const CAT_BG: [number, number, number] = [239, 246, 255];
  const TOTAL_BG: [number, number, number] = [226, 232, 240];
  const CRIMSON: [number, number, number] = [185, 28, 28];
  const EMERALD: [number, number, number] = [5, 150, 105];
  const AMBER: [number, number, number] = [180, 83, 9];

  const getLastY = () =>
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;

  // ---------------------------------------------------------------------------
  // COVER HEADER BANNER
  // ---------------------------------------------------------------------------
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 86, 'F');
  doc.setFillColor(...INDIGO);
  doc.rect(0, 86, pageWidth, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('FinLens AI - Executive Financial Report', marginX, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(
    pdfSafeText(`${metadata.companyName}  |  ${metadata.reportingPeriod}`),
    marginX,
    54
  );

  doc.setTextColor(148, 163, 184);
  doc.setFontSize(8.5);
  const currencyBannerLabel =
    metadata.currencyCode.toUpperCase() === pdfSym.toUpperCase()
      ? metadata.currencyCode
      : `${metadata.currencyCode} (${pdfSym})`;
  doc.text(
    pdfSafeText(
      `IFRS 18 & IAS 7 (Amended) Compliant  |  Reporting Currency: ${currencyBannerLabel}  |  Generated: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}`
    ),
    marginX,
    72
  );

  // ---------------------------------------------------------------------------
  // EXECUTIVE KPI SNAPSHOT STRIP (6 BOXES ON PAGE 1)
  // ---------------------------------------------------------------------------
  let y = 104;
  const grossMarginRatio = pkg.ratios.find((r) => r.id === 'gross-margin');
  const currentRatio = pkg.ratios.find((r) => r.id === 'current-ratio');

  const kpiCards = [
    {
      label: 'OPERATING REVENUE',
      value: pdfSafeText(formatCurrency(pkg.incomeStatement.revenueFromOperations, pdfSym, { compact: true })),
      sub: `Total: ${pdfSafeText(formatCurrency(pkg.incomeStatement.totalRevenue, pdfSym, { compact: true }))}`,
    },
    {
      label: 'NET PROFIT (PAT)',
      value: pdfSafeText(formatCurrency(pkg.incomeStatement.netProfit, pdfSym, { compact: true })),
      sub: `Op. Profit: ${pdfSafeText(formatCurrency(pkg.incomeStatement.operatingProfit, pdfSym, { compact: true }))}`,
    },
    {
      label: 'GROSS MARGIN',
      value: grossMarginRatio?.formattedValue ?? 'N/A',
      sub: `EBITDA: ${pdfSafeText(formatCurrency(pkg.incomeStatement.ebitda, pdfSym, { compact: true }))}`,
    },
    {
      label: 'CURRENT RATIO',
      value: currentRatio?.formattedValue ?? 'N/A',
      sub: `Assets: ${pdfSafeText(formatCurrency(pkg.balanceSheet.totalAssets, pdfSym, { compact: true }))}`,
    },
    {
      label: 'BREAK-EVEN SALES',
      value: pdfSafeText(formatCurrency(pkg.marginalCosting.breakEvenSales, pdfSym, { compact: true })),
      sub: `P/V Ratio: ${formatPct(pkg.marginalCosting.pvRatioPct)}`,
    },
    {
      label: 'MARGIN OF SAFETY',
      value: formatPct(pkg.marginalCosting.marginOfSafetyPct),
      sub: pdfSafeText(formatCurrency(pkg.marginalCosting.marginOfSafetyValue, pdfSym, { compact: true })),
    },
  ];

  const cardGap = 8;
  const cardWidth = (contentWidth - cardGap * 2) / 3;
  const cardHeight = 46;

  kpiCards.forEach((card, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const cx = marginX + col * (cardWidth + cardGap);
    const cy = y + row * (cardHeight + cardGap);

    doc.setFillColor(...ZEBRA);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.6);
    doc.roundedRect(cx, cy, cardWidth, cardHeight, 4, 4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(card.label, cx + 9, cy + 13);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...NAVY);
    doc.text(card.value, cx + 9, cy + 28);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(card.sub, cx + 9, cy + 40);
  });

  y += cardHeight * 2 + cardGap + 20;

  const ensureSpace = (neededPt: number) => {
    if (y + neededPt > pageHeight - 48) {
      doc.addPage();
      y = 44;
    }
  };

  const sectionTitle = (title: string, subtitle?: string) => {
    ensureSpace(100);
    doc.setFillColor(...INDIGO);
    doc.rect(marginX, y - 10, 3, 13, 'F');
    doc.setTextColor(...NAVY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text(pdfSafeText(title), marginX + 9, y);
    if (subtitle) {
      y += 12;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...SLATE_MUTED);
      doc.text(pdfSafeText(subtitle), marginX + 9, y);
    }
    y += 10;
  };

  const baseTableConfig = {
    margin: { left: marginX, right: marginX, bottom: 44 },
    tableLineColor: BORDER,
    tableLineWidth: 0.5,
    styles: {
      font: 'helvetica' as const,
      fontSize: 8.5,
      textColor: SLATE_DARK,
      cellPadding: { top: 4.5, right: 6, bottom: 4.5, left: 6 },
      lineColor: BORDER,
      lineWidth: 0.35,
      valign: 'middle' as const,
    },
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255] as [number, number, number],
      fontStyle: 'bold' as const,
      fontSize: 8.5,
      cellPadding: { top: 6, right: 6, bottom: 6, left: 6 },
    },
    alternateRowStyles: {
      fillColor: ZEBRA,
    },
  };

  // ---------------------------------------------------------------------------
  // 1. IFRS 18 STATEMENT OF PROFIT OR LOSS
  // ---------------------------------------------------------------------------
  sectionTitle(
    '1. Statement of Profit or Loss (IFRS 18)',
    'Defined Operating, Investing, Financing, and Income Taxes categories with mandatory IFRS 18 subtotals'
  );
  autoTable(doc, {
    ...baseTableConfig,
    startY: y,
    head: [['Line Item / IFRS 18 Category', `Amount (${pdfSym})`, '% of Rev', 'Standard Ref']],
    body: pkg.incomeStatement.lines.map((l) =>
      l.isCategoryHeader
        ? [pdfSafeText(l.label), '', '', pdfSafeText(l.ifrsTag ?? '')]
        : [
            `${'   '.repeat(l.indent ?? 0)}${pdfSafeText(l.label)}`,
            pdfAmt(l.amount, pdfSym, true),
            formatPct(l.pctOfBase),
            pdfSafeText(l.ifrsTag ?? ''),
          ]
    ),
    columnStyles: {
      0: { cellWidth: contentWidth - 110 - 54 - 92 },
      1: { cellWidth: 110, halign: 'right' },
      2: { cellWidth: 54, halign: 'right' },
      3: { cellWidth: 92, halign: 'left', fontSize: 7.5, textColor: SLATE_MUTED },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && (data.column.index === 1 || data.column.index === 2)) {
        data.cell.styles.halign = 'right';
      }
      const line = pkg.incomeStatement.lines[data.row.index];
      if (data.section === 'body' && line) {
        if (line.isCategoryHeader) {
          data.cell.styles.fillColor = CAT_BG;
          data.cell.styles.textColor = INDIGO;
          data.cell.styles.fontStyle = 'bold';
        } else if (line.isTotal) {
          data.cell.styles.fillColor = TOTAL_BG;
          data.cell.styles.textColor = NAVY;
          data.cell.styles.fontStyle = 'bold';
        } else if (line.isSubtotal) {
          data.cell.styles.fillColor = SUBTOTAL_BG;
          data.cell.styles.textColor = NAVY;
          data.cell.styles.fontStyle = 'bold';
        } else if (data.column.index === 1 && line.amount < -0.005) {
          data.cell.styles.textColor = CRIMSON;
        }
      }
    },
  });
  y = getLastY() + 22;

  // ---------------------------------------------------------------------------
  // 2. STATEMENT OF FINANCIAL POSITION (BALANCE SHEET — IFRS 18)
  // ---------------------------------------------------------------------------
  sectionTitle(
    '2. Statement of Financial Position (Balance Sheet - IFRS 18)',
    pkg.balanceSheet.isBalanced
      ? `Balance Verified: Total Assets (${pdfAmt(pkg.balanceSheet.totalAssets, pdfSym)}) = Total Equity & Liabilities (${pdfAmt(pkg.balanceSheet.totalEquityAndLiabilities, pdfSym)})`
      : `Balance Variance Detected: ${pdfAmt(pkg.balanceSheet.balanceDifference, pdfSym)}`
  );

  interface StyledRowMeta {
    kind: 'section' | 'subtotal' | 'total' | 'normal';
    isNeg?: boolean;
  }
  const bsMeta: StyledRowMeta[] = [];
  const bsBody: string[][] = [];

  bsMeta.push({ kind: 'section' });
  bsBody.push(['ASSETS (NON-CURRENT & CURRENT)', '', '']);
  for (const l of pkg.balanceSheet.assetsLines) {
    bsMeta.push({
      kind: l.isTotal ? 'total' : l.isSubtotal ? 'subtotal' : 'normal',
      isNeg: l.amount < -0.005,
    });
    bsBody.push([
      `${'   '.repeat(l.indent ?? 0)}${pdfSafeText(l.label)}`,
      pdfAmt(l.amount, pdfSym, true),
      formatPct(l.pctOfBase),
    ]);
  }

  bsMeta.push({ kind: 'section' });
  bsBody.push(['EQUITY & LIABILITIES', '', '']);
  for (const l of pkg.balanceSheet.equityAndLiabilitiesLines) {
    bsMeta.push({
      kind: l.isTotal ? 'total' : l.isSubtotal ? 'subtotal' : 'normal',
      isNeg: l.amount < -0.005,
    });
    bsBody.push([
      `${'   '.repeat(l.indent ?? 0)}${pdfSafeText(l.label)}`,
      pdfAmt(l.amount, pdfSym, true),
      formatPct(l.pctOfBase),
    ]);
  }

  autoTable(doc, {
    ...baseTableConfig,
    startY: y,
    head: [['Account Group / Line Item', `Amount (${pdfSym})`, '% of Assets']],
    body: bsBody,
    columnStyles: {
      0: { cellWidth: contentWidth - 120 - 65 },
      1: { cellWidth: 120, halign: 'right' },
      2: { cellWidth: 65, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && (data.column.index === 1 || data.column.index === 2)) {
        data.cell.styles.halign = 'right';
      }
      const meta = bsMeta[data.row.index];
      if (data.section === 'body' && meta) {
        if (meta.kind === 'section') {
          data.cell.styles.fillColor = CAT_BG;
          data.cell.styles.textColor = INDIGO;
          data.cell.styles.fontStyle = 'bold';
        } else if (meta.kind === 'total') {
          data.cell.styles.fillColor = TOTAL_BG;
          data.cell.styles.textColor = NAVY;
          data.cell.styles.fontStyle = 'bold';
        } else if (meta.kind === 'subtotal') {
          data.cell.styles.fillColor = SUBTOTAL_BG;
          data.cell.styles.textColor = NAVY;
          data.cell.styles.fontStyle = 'bold';
        } else if (data.column.index === 1 && meta.isNeg) {
          data.cell.styles.textColor = CRIMSON;
        }
      }
    },
  });
  y = getLastY() + 22;

  // ---------------------------------------------------------------------------
  // 3. STATEMENT OF CASH FLOWS (IAS 7 AS AMENDED BY IFRS 18)
  // ---------------------------------------------------------------------------
  sectionTitle(
    '3. Statement of Cash Flows (IAS 7 - Indirect Method)',
    pkg.cashFlow.mode === 'comparative'
      ? 'Full Multi-Period Reconciliation starting from IFRS 18 Operating Profit'
      : 'Single-Period Estimated Cash Bridge starting from IFRS 18 Operating Profit'
  );

  const cfMeta: StyledRowMeta[] = [];
  const cfBody: string[][] = [];

  const pushCfSection = (title: string, items: typeof pkg.cashFlow.operatingActivities) => {
    cfMeta.push({ kind: 'section' });
    cfBody.push([title, '']);
    for (const l of items) {
      cfMeta.push({
        kind: l.isTotal ? 'total' : l.isSubtotal ? 'subtotal' : 'normal',
        isNeg: l.amount < -0.005,
      });
      cfBody.push([
        `${'   '.repeat(l.indent ?? 0)}${pdfSafeText(l.label)}`,
        pdfAmt(l.amount, pdfSym, true),
      ]);
    }
  };

  pushCfSection('A. Cash Flows from Operating Activities (IAS 7.18)', pkg.cashFlow.operatingActivities);
  pushCfSection('B. Cash Flows from Investing Activities (IAS 7.34A)', pkg.cashFlow.investingActivities);
  pushCfSection('C. Cash Flows from Financing Activities (IAS 7.34A)', pkg.cashFlow.financingActivities);

  cfMeta.push({ kind: 'subtotal', isNeg: pkg.cashFlow.netChangeInCash < -0.005 });
  cfBody.push(['Net Increase / (Decrease) in Cash & Equivalents (A + B + C)', pdfAmt(pkg.cashFlow.netChangeInCash, pdfSym, true)]);
  cfMeta.push({ kind: 'normal' });
  cfBody.push(['Add: Opening Cash and Cash Equivalents', pdfAmt(pkg.cashFlow.openingCash, pdfSym, true)]);
  cfMeta.push({ kind: 'total' });
  cfBody.push(['Closing Cash and Cash Equivalents', pdfAmt(pkg.cashFlow.closingCash, pdfSym, true)]);

  autoTable(doc, {
    ...baseTableConfig,
    startY: y,
    head: [['Cash Flow Activity', `Amount (${pdfSym})`]],
    body: cfBody,
    columnStyles: {
      0: { cellWidth: contentWidth - 130 },
      1: { cellWidth: 130, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index === 1) {
        data.cell.styles.halign = 'right';
      }
      const meta = cfMeta[data.row.index];
      if (data.section === 'body' && meta) {
        if (meta.kind === 'section') {
          data.cell.styles.fillColor = CAT_BG;
          data.cell.styles.textColor = INDIGO;
          data.cell.styles.fontStyle = 'bold';
        } else if (meta.kind === 'total') {
          data.cell.styles.fillColor = TOTAL_BG;
          data.cell.styles.textColor = NAVY;
          data.cell.styles.fontStyle = 'bold';
        } else if (meta.kind === 'subtotal') {
          data.cell.styles.fillColor = SUBTOTAL_BG;
          data.cell.styles.textColor = NAVY;
          data.cell.styles.fontStyle = 'bold';
        } else if (data.column.index === 1 && meta.isNeg) {
          data.cell.styles.textColor = CRIMSON;
        }
      }
    },
  });
  y = getLastY() + 22;

  // ---------------------------------------------------------------------------
  // 4. FUND FLOW STATEMENT (SOURCES & APPLICATIONS + WORKING CAPITAL CHANGE)
  // ---------------------------------------------------------------------------
  sectionTitle(
    '4. Fund Flow Statement (Sources & Applications of Funds)',
    `Net Working Capital Change: ${pdfAmt(pkg.fundFlow.netChangeInWC, pdfSym, true)} (Opening NWC: ${pdfAmt(pkg.fundFlow.openingNWC, pdfSym)} -> Closing NWC: ${pdfAmt(pkg.fundFlow.closingNWC, pdfSym)})`
  );

  const ffMeta: StyledRowMeta[] = [];
  const ffBody: string[][] = [];

  ffMeta.push({ kind: 'section' });
  ffBody.push(['SOURCES OF FUNDS', '']);
  for (const s of pkg.fundFlow.sourcesOfFunds) {
    ffMeta.push({ kind: 'normal' });
    ffBody.push([`   ${pdfSafeText(s.label)}`, pdfAmt(s.amount, pdfSym, true)]);
  }
  ffMeta.push({ kind: 'subtotal' });
  ffBody.push(['Total Sources of Funds', pdfAmt(pkg.fundFlow.totalSources, pdfSym, true)]);

  ffMeta.push({ kind: 'section' });
  ffBody.push(['APPLICATIONS OF FUNDS', '']);
  for (const a of pkg.fundFlow.applicationsOfFunds) {
    ffMeta.push({ kind: 'normal' });
    ffBody.push([`   ${pdfSafeText(a.label)}`, pdfAmt(a.amount, pdfSym, true)]);
  }
  ffMeta.push({ kind: 'total' });
  ffBody.push(['Total Applications of Funds', pdfAmt(pkg.fundFlow.totalApplications, pdfSym, true)]);

  autoTable(doc, {
    ...baseTableConfig,
    startY: y,
    head: [['Fund Flow Component', `Amount (${pdfSym})`]],
    body: ffBody,
    columnStyles: {
      0: { cellWidth: contentWidth - 130 },
      1: { cellWidth: 130, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index === 1) {
        data.cell.styles.halign = 'right';
      }
      const meta = ffMeta[data.row.index];
      if (data.section === 'body' && meta) {
        if (meta.kind === 'section') {
          data.cell.styles.fillColor = CAT_BG;
          data.cell.styles.textColor = INDIGO;
          data.cell.styles.fontStyle = 'bold';
        } else if (meta.kind === 'total') {
          data.cell.styles.fillColor = TOTAL_BG;
          data.cell.styles.textColor = NAVY;
          data.cell.styles.fontStyle = 'bold';
        } else if (meta.kind === 'subtotal') {
          data.cell.styles.fillColor = SUBTOTAL_BG;
          data.cell.styles.textColor = NAVY;
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });
  y = getLastY() + 22;

  // ---------------------------------------------------------------------------
  // 5. COMPREHENSIVE FINANCIAL RATIO ANALYSIS SUITE
  // ---------------------------------------------------------------------------
  sectionTitle(
    '5. Financial Ratio Analysis Suite',
    'Liquidity, Profitability, Solvency & Efficiency ratios with institutional health benchmarks'
  );
  autoTable(doc, {
    ...baseTableConfig,
    startY: y,
    head: [['Category', 'Financial Ratio', 'Computed', 'Status', 'Benchmark']],
    body: pkg.ratios.map((r) => [
      pdfSafeText(r.category),
      pdfSafeText(r.name),
      pdfSafeText(
        r.unit === 'currency' && r.value !== null
          ? formatCurrency(r.value, pdfSym, { compact: true })
          : r.formattedValue
      ),
      pdfSafeText(r.health),
      pdfSafeText(r.benchmark),
    ]),
    columnStyles: {
      0: { cellWidth: 74, fontStyle: 'bold', textColor: SLATE_MUTED, fontSize: 8 },
      1: { cellWidth: contentWidth - 74 - 92 - 58 - 84 },
      2: { cellWidth: 92, halign: 'right', fontStyle: 'bold', textColor: NAVY },
      3: { cellWidth: 58, halign: 'center', fontStyle: 'bold', fontSize: 8 },
      4: { cellWidth: 84, halign: 'right', textColor: SLATE_MUTED, fontSize: 8 },
    },
    didParseCell: (data) => {
      if (data.section === 'head') {
        if (data.column.index === 2 || data.column.index === 4) data.cell.styles.halign = 'right';
        if (data.column.index === 3) data.cell.styles.halign = 'center';
      }
      if (data.section === 'body' && data.column.index === 3) {
        const health = pkg.ratios[data.row.index]?.health;
        if (health === 'Healthy') data.cell.styles.textColor = EMERALD;
        else if (health === 'Caution') data.cell.styles.textColor = AMBER;
        else if (health === 'Risk') data.cell.styles.textColor = CRIMSON;
        else data.cell.styles.textColor = SLATE_MUTED;
      }
    },
  });
  y = getLastY() + 22;

  // ---------------------------------------------------------------------------
  // 6. MARGINAL COSTING (CVP), DUPONT ROE & ALTMAN Z'-SCORE
  // ---------------------------------------------------------------------------
  sectionTitle(
    "6. Marginal Costing (CVP), DuPont ROE & Altman Z'-Score",
    'Cost-Volume-Profit break-even analytics, structural ROE decomposition, and credit distress model'
  );
  const mc = pkg.marginalCosting;
  const cvpRows = [
    ['Total Sales (Revenue)', pdfAmt(mc.sales, pdfSym, true)],
    ['Less: Total Variable Costs', pdfAmt(-mc.variableCosts, pdfSym, true)],
    ['Contribution Margin', pdfAmt(mc.contributionMargin, pdfSym, true)],
    ['Less: Total Fixed Costs', pdfAmt(-mc.fixedCosts, pdfSym, true)],
    ['Pre-Tax Profit (EBT)', pdfAmt(mc.profit, pdfSym, true)],
    ['Profit-Volume (P/V) Ratio', formatPct(mc.pvRatioPct)],
    [
      'Break-Even Point (Sales Value / Units)',
      `${pdfAmt(mc.breakEvenSales, pdfSym, false)}${mc.breakEvenUnits !== null ? `  (${Math.round(mc.breakEvenUnits).toLocaleString('en-US')} units)` : ''}`,
    ],
    [
      'Margin of Safety (Value / %)',
      `${pdfAmt(mc.marginOfSafetyValue, pdfSym, false)}  (${formatPct(mc.marginOfSafetyPct)})`,
    ],
    [
      `Sales Required for Target Profit (${pdfAmt(metadata.targetProfit, pdfSym, false)})`,
      pdfAmt(mc.salesForTargetProfit, pdfSym, false),
    ],
    [
      'DuPont 3-Step ROE (Margin x Turnover x Leverage)',
      `${formatPct(pkg.duPont.roe3StepPct)}  (${formatPct(pkg.duPont.netProfitMarginPct)} x ${pkg.duPont.assetTurnover?.toFixed(2) ?? 'N/A'}x x ${pkg.duPont.equityMultiplier?.toFixed(2) ?? 'N/A'}x)`,
    ],
    ['DuPont 5-Step ROE', formatPct(pkg.duPont.roe5StepPct)],
    [
      "Altman Z'-Score (Book-Equity Solvency Model)",
      pkg.altmanZ.zScore !== null
        ? `${pkg.altmanZ.zScore.toFixed(2)} (${pkg.altmanZ.zone} Zone)`
        : 'N/A',
    ],
  ];

  autoTable(doc, {
    ...baseTableConfig,
    startY: y,
    head: [['Analytical Metric', 'Computed Result']],
    body: cvpRows,
    columnStyles: {
      0: { cellWidth: contentWidth - 190 },
      1: { cellWidth: 190, halign: 'right', fontStyle: 'bold', textColor: NAVY },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index === 1) {
        data.cell.styles.halign = 'right';
      }
      if (data.section === 'body' && (data.row.index === 2 || data.row.index === 4)) {
        data.cell.styles.fillColor = SUBTOTAL_BG;
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });
  y = getLastY() + 22;

  // ---------------------------------------------------------------------------
  // 7. CFO EXECUTIVE FINANCIAL COMMENTARY (IF GENERATED)
  // ---------------------------------------------------------------------------
  if (commentary) {
    sectionTitle('7. CFO Executive Financial Commentary', 'AI-synthesized board briefing grounded in computed figures');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...INDIGO);
    const headlineLines = doc.splitTextToSize(pdfSafeText(commentary.headline), contentWidth);
    ensureSpace(headlineLines.length * 14 + 20);
    doc.text(headlineLines, marginX, y + 4);
    y += headlineLines.length * 14 + 8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_DARK);
    const overviewLines = doc.splitTextToSize(pdfSafeText(commentary.executiveOverview), contentWidth);
    ensureSpace(overviewLines.length * 12 + 20);
    doc.text(overviewLines, marginX, y);
    y += overviewLines.length * 12 + 12;

    if (commentary.keyStrengths.length > 0 || commentary.redFlagsAndRisks.length > 0) {
      const maxLen = Math.max(commentary.keyStrengths.length, commentary.redFlagsAndRisks.length);
      const swBody = Array.from({ length: maxLen }, (_, idx) => [
        commentary.keyStrengths[idx] ? `- ${pdfSafeText(commentary.keyStrengths[idx])}` : '',
        commentary.redFlagsAndRisks[idx] ? `- ${pdfSafeText(commentary.redFlagsAndRisks[idx])}` : '',
      ]);
      autoTable(doc, {
        ...baseTableConfig,
        startY: y,
        head: [['Key Financial Strengths', 'Red Flags & Risk Areas']],
        body: swBody,
        columnStyles: {
          0: { cellWidth: contentWidth / 2 },
          1: { cellWidth: contentWidth / 2 },
        },
      });
      y = getLastY() + 16;
    }

    if (commentary.strategicRecommendations.length > 0) {
      autoTable(doc, {
        ...baseTableConfig,
        startY: y,
        head: [['Horizon', 'Strategic Action', 'Expected Financial Impact']],
        body: commentary.strategicRecommendations.map((r) => [
          pdfSafeText(r.priority),
          pdfSafeText(r.action),
          pdfSafeText(r.expectedImpact),
        ]),
        columnStyles: {
          0: { cellWidth: 72, fontStyle: 'bold', textColor: INDIGO },
          1: { cellWidth: (contentWidth - 72) * 0.48 },
          2: { cellWidth: (contentWidth - 72) * 0.52 },
        },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // RUNNING FOOTER WITH PAGE NUMBERS ON EVERY PAGE
  // ---------------------------------------------------------------------------
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.5);
    doc.line(marginX, pageHeight - 32, pageWidth - marginX, pageHeight - 32);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(
      pdfSafeText(`FinLens AI  |  ${metadata.companyName}  |  IFRS 18 & IAS 7 Financial Report (${metadata.currencyCode})`),
      marginX,
      pageHeight - 20
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 20, { align: 'right' });
  }

  return doc;
}

export function exportExecutivePdfReport(params: {
  metadata: CompanyMetadata;
  pkg: ComputedFinancialPackage;
  commentary: ExecutiveCommentary | null;
}): void {
  const doc = buildExecutivePdfDocument(params);
  doc.save(`${safeFileSlug(params.metadata.companyName)}-ifrs18-executive-report.pdf`);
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

export function exportBlankTrialBalanceTemplateCsv(): void {
  const csv = toCsv([
    ['Account Code', 'Account Name', 'Debit', 'Credit', 'Prior Debit', 'Prior Credit'],
    ['1010', 'Cash & Bank Balances', 0, 0, 0, 0],
    ['1020', 'Trade Receivables', 0, 0, 0, 0],
    ['1510', 'Property Plant & Equipment', 0, 0, 0, 0],
    ['2010', 'Trade Payables', 0, 0, 0, 0],
    ['2510', 'Long-Term Borrowings', 0, 0, 0, 0],
    ['3010', 'Share Capital', 0, 0, 0, 0],
    ['3020', 'Retained Earnings', 0, 0, 0, 0],
    ['4010', 'Revenue from Operations', 0, 0, 0, 0],
    ['5010', 'Cost of Goods Sold / Purchases', 0, 0, 0, 0],
    ['6010', 'Operating Expenses (Salaries / Rent / Admin)', 0, 0, 0, 0],
    ['8010', 'Finance Costs (Interest Expense)', 0, 0, 0, 0],
  ]);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, 'finlens-trial-balance-template.csv');
}
