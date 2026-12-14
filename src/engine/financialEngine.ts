import type {
  AltmanZScore,
  BalanceSheet,
  CashFlowStatement,
  CommonSizeRow,
  CompanyMetadata,
  ComputedFinancialPackage,
  CVPChartPoint,
  DuPontAnalysis,
  FinancialRatio,
  FundFlowStatement,
  IncomeStatement,
  MarginalCostingBase,
  OpeningBalances,
  RatioHealth,
  ReconciliationSummary,
  SensitivityInputs,
  SensitivityResult,
  StatementLineItem,
  TrialBalanceLine,
  WorkingCapitalRow,
  YearEndAdjustments,
} from '../types/financial';
import { formatCurrency } from './numberParser';

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function safeDiv(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || Math.abs(denominator) < 1e-9) {
    return null;
  }
  return numerator / denominator;
}

export function computeReconciliation(lines: TrialBalanceLine[]): ReconciliationSummary {
  let totalDebits = 0;
  let totalCredits = 0;
  let hasComparativePeriod = false;

  for (const line of lines) {
    totalDebits += Number(line.debit) || 0;
    totalCredits += Number(line.credit) || 0;
    if ((line.priorDebit && line.priorDebit > 0) || (line.priorCredit && line.priorCredit > 0)) {
      hasComparativePeriod = true;
    }
  }

  totalDebits = round2(totalDebits);
  totalCredits = round2(totalCredits);
  const variance = round2(totalDebits - totalCredits);

  return {
    totalDebits,
    totalCredits,
    variance,
    isBalanced: Math.abs(variance) < 0.01 && lines.length > 0,
    lineCount: lines.length,
    hasComparativePeriod,
  };
}

/**
 * Derive opening balances automatically from comparative TB columns if user hasn't
 * manually overridden openingBalances.
 */
export function deriveOpeningBalancesFromTB(lines: TrialBalanceLine[]): OpeningBalances | null {
  const hasPrior = lines.some((l) => (l.priorDebit ?? 0) > 0 || (l.priorCredit ?? 0) > 0);
  if (!hasPrior) return null;

  let cash = 0;
  let receivables = 0;
  let inventory = 0;
  let otherCA = 0;
  let grossFixed = 0;
  let accumDep = 0;
  let intangibles = 0;
  let payables = 0;
  let stDebt = 0;
  let otherCL = 0;
  let ncl = 0;
  let shareCap = 0;
  let retained = 0;

  for (const l of lines) {
    const dr = l.priorDebit ?? 0;
    const cr = l.priorCredit ?? 0;
    const netDr = dr - cr;
    const netCr = cr - dr;

    switch (l.category) {
      case 'Current Assets':
        if (l.subType === 'cash_and_equivalents') cash += netDr;
        else if (l.subType === 'trade_receivables') receivables += netDr;
        else otherCA += netDr;
        break;
      case 'Direct Costs / COGS':
        if (l.subType === 'opening_inventory') inventory += l.debit - l.credit; // Current opening inventory IS prior closing inventory
        break;
      case 'Non-Current Assets':
        if (l.subType === 'accumulated_depreciation') accumDep += netCr;
        else if (l.subType === 'intangible_other_nca') intangibles += netDr;
        else grossFixed += netDr;
        break;
      case 'Current Liabilities':
        if (l.subType === 'trade_payables') payables += netCr;
        else if (l.subType === 'short_term_debt') stDebt += netCr;
        else otherCL += netCr;
        break;
      case 'Non-Current Liabilities':
        ncl += netCr;
        break;
      case 'Equity':
        if (l.subType === 'share_capital') shareCap += netCr;
        else if (l.subType === 'retained_earnings') retained += netCr;
        break;
    }
  }

  return {
    enabled: true,
    cashAndEquivalents: round2(cash),
    tradeReceivables: round2(receivables),
    inventory: round2(inventory),
    otherCurrentAssets: round2(otherCA),
    netNonCurrentAssets: round2(grossFixed - accumDep + intangibles),
    tradePayables: round2(payables),
    shortTermDebt: round2(stDebt),
    otherCurrentLiabilities: round2(otherCL),
    nonCurrentLiabilities: round2(ncl),
    shareCapital: round2(shareCap),
    retainedEarnings: round2(retained),
  };
}

export function computeFinancialPackage(
  lines: TrialBalanceLine[],
  adjustments: YearEndAdjustments,
  openingBalances: OpeningBalances,
  metadata: CompanyMetadata
): ComputedFinancialPackage {
  const reconciliation = computeReconciliation(lines);
  const sym = metadata.currencySymbol || '$';

  // ---------------------------------------------------------------------------
  // 1. AGGREGATE TRIAL BALANCE ACCOUNTS
  // ---------------------------------------------------------------------------
  let operatingRevenueRaw = 0;
  let otherIncomeRaw = 0;
  let openingInventory = 0;
  let purchasesAndDirectCosts = 0;
  let opexExclDepRaw = 0;
  let tbDepreciation = 0;
  let financeCosts = 0;

  let grossFixedAssets = 0;
  let tbAccumulatedDepreciation = 0;
  let otherNonCurrentAssets = 0;
  let cashAndEquivalents = 0;
  let grossReceivables = 0;
  let tbOtherCurrentAssets = 0;

  let shareCapital = 0;
  let reservesAndRetainedEarnings = 0;
  let drawingsDividends = 0;
  let longTermDebt = 0;
  let otherNonCurrentLiabilities = 0;
  let tradePayables = 0;
  let shortTermDebt = 0;
  let tbOtherCurrentLiabilities = 0;

  const revenueBreakdown: { name: string; amount: number }[] = [];
  const cogsBreakdown: { name: string; amount: number }[] = [];
  const opexBreakdown: { name: string; amount: number }[] = [];

  for (const line of lines) {
    const dr = Number(line.debit) || 0;
    const cr = Number(line.credit) || 0;
    const netDr = dr - cr;
    const netCr = cr - dr;

    switch (line.category) {
      case 'Revenue': {
        if (line.subType === 'other_income') {
          otherIncomeRaw += netCr;
        } else {
          operatingRevenueRaw += netCr;
        }
        revenueBreakdown.push({ name: line.accountName, amount: round2(netCr) });
        break;
      }
      case 'Direct Costs / COGS': {
        if (line.subType === 'opening_inventory') {
          openingInventory += netDr;
        } else {
          purchasesAndDirectCosts += netDr;
        }
        cogsBreakdown.push({ name: line.accountName, amount: round2(netDr) });
        break;
      }
      case 'Indirect Operating Expenses': {
        if (line.subType === 'depreciation_amortization') {
          tbDepreciation += netDr;
        } else {
          opexExclDepRaw += netDr;
          opexBreakdown.push({ name: line.accountName, amount: round2(netDr) });
        }
        break;
      }
      case 'Finance Costs': {
        financeCosts += netDr;
        break;
      }
      case 'Non-Current Assets': {
        if (line.subType === 'accumulated_depreciation') {
          tbAccumulatedDepreciation += netCr;
        } else if (line.subType === 'intangible_other_nca') {
          otherNonCurrentAssets += netDr;
        } else {
          grossFixedAssets += netDr;
        }
        break;
      }
      case 'Current Assets': {
        if (line.subType === 'cash_and_equivalents') {
          cashAndEquivalents += netDr;
        } else if (line.subType === 'trade_receivables') {
          grossReceivables += netDr;
        } else {
          tbOtherCurrentAssets += netDr;
        }
        break;
      }
      case 'Equity': {
        if (line.subType === 'share_capital') {
          shareCapital += netCr;
        } else if (line.subType === 'drawings_dividends') {
          drawingsDividends += netDr;
        } else {
          reservesAndRetainedEarnings += netCr;
        }
        break;
      }
      case 'Non-Current Liabilities': {
        if (line.subType === 'long_term_debt') {
          longTermDebt += netCr;
        } else {
          otherNonCurrentLiabilities += netCr;
        }
        break;
      }
      case 'Current Liabilities': {
        if (line.subType === 'trade_payables') {
          tradePayables += netCr;
        } else if (line.subType === 'short_term_debt') {
          shortTermDebt += netCr;
        } else {
          tbOtherCurrentLiabilities += netCr;
        }
        break;
      }
    }
  }

  // Year-end adjustment amounts (clamped to valid numeric values)
  const closingInventory = round2(Math.max(0, Number(adjustments.closingInventory) || 0));
  const accruedExpenses = round2(Math.max(0, Number(adjustments.accruedExpenses) || 0));
  const prepaidExpenses = round2(Math.max(0, Number(adjustments.prepaidExpenses) || 0));
  const unearnedRevenue = round2(Math.max(0, Number(adjustments.unearnedRevenue) || 0));
  const badDebtProvision = round2(Math.max(0, Number(adjustments.badDebtProvision) || 0));
  const taxRatePct = Math.max(0, Math.min(100, Number(adjustments.corporateTaxRatePct) || 0));

  const additionalDep = adjustments.useDepreciationRate
    ? round2(Math.max(0, grossFixedAssets * ((Number(adjustments.depreciationRatePct) || 0) / 100)))
    : round2(Math.max(0, Number(adjustments.additionalDepreciation) || 0));

  // ---------------------------------------------------------------------------
  // 2. STATEMENT OF PROFIT OR LOSS (IFRS 18 COMPLIANT)
  // Defined Categories: Operating, Investing, Financing, Income Taxes
  // Mandatory Subtotals: (1) Operating Profit or Loss, (2) Profit or Loss before Financing and Income Taxes
  // ---------------------------------------------------------------------------
  const revenueFromOperations = round2(operatingRevenueRaw - unearnedRevenue);
  const investingIncome = round2(otherIncomeRaw);
  const otherIncome = investingIncome;
  const totalRevenue = round2(revenueFromOperations + investingIncome);

  const cogs = round2(openingInventory + purchasesAndDirectCosts - closingInventory);
  const grossProfit = round2(revenueFromOperations - cogs);

  const operatingExpensesExclDep = round2(
    opexExclDepRaw + accruedExpenses - prepaidExpenses + badDebtProvision
  );
  const ebitda = round2(grossProfit - operatingExpensesExclDep);
  const depreciationAndAmortization = round2(tbDepreciation + additionalDep);
  // IFRS 18 Mandatory Subtotal 1: Operating Profit or Loss
  const operatingProfit = round2(ebitda - depreciationAndAmortization);
  // IFRS 18 Mandatory Subtotal 2: Profit or Loss before Financing and Income Taxes (EBIT)
  const profitBeforeFinancingAndTax = round2(operatingProfit + investingIncome);
  const ebit = profitBeforeFinancingAndTax;
  financeCosts = round2(financeCosts);
  const ebt = round2(profitBeforeFinancingAndTax - financeCosts);
  const taxExpense = ebt > 0 ? round2(ebt * (taxRatePct / 100)) : 0;
  const netProfit = round2(ebt - taxExpense);

  const revBase = Math.abs(revenueFromOperations) > 0.01 ? revenueFromOperations : (Math.abs(totalRevenue) > 0.01 ? totalRevenue : null);
  const pctOfRev = (v: number) => (revBase ? round2((v / revBase) * 100) : null);

  const incomeLines: StatementLineItem[] = [
    { label: 'Operating Category (IFRS 18)', amount: 0, isCategoryHeader: true, ifrsTag: 'IFRS 18.52' },
    { label: 'Revenue from Operations (Net of Unearned)', amount: revenueFromOperations, indent: 1, pctOfBase: pctOfRev(revenueFromOperations) },
    ...(openingInventory !== 0
      ? [{ label: 'Opening Inventory', amount: openingInventory, indent: 2, pctOfBase: pctOfRev(openingInventory) }]
      : []),
    { label: 'Purchases & Direct Costs', amount: round2(purchasesAndDirectCosts), indent: 2, pctOfBase: pctOfRev(purchasesAndDirectCosts) },
    ...(closingInventory !== 0
      ? [{ label: 'Less: Closing Inventory', amount: -closingInventory, indent: 2, isNegative: true, pctOfBase: pctOfRev(-closingInventory) }]
      : []),
    { label: 'Cost of Sales (COGS)', amount: cogs, indent: 1, isSubtotal: true, pctOfBase: pctOfRev(cogs) },
    { label: 'Gross Profit', amount: grossProfit, isSubtotal: true, pctOfBase: pctOfRev(grossProfit) },
    { label: 'Indirect Operating Expenses (excl. D&A)', amount: operatingExpensesExclDep, indent: 1, pctOfBase: pctOfRev(operatingExpensesExclDep) },
    { label: 'EBITDA (Management-Defined Performance Measure)', amount: ebitda, isSubtotal: true, ifrsTag: 'IFRS 18 MPM', pctOfBase: pctOfRev(ebitda) },
    { label: 'Less: Depreciation & Amortization', amount: depreciationAndAmortization, indent: 1, pctOfBase: pctOfRev(depreciationAndAmortization) },
    { label: 'Operating Profit or Loss', amount: operatingProfit, isSubtotal: true, ifrsTag: 'IFRS 18 Mandatory Subtotal', pctOfBase: pctOfRev(operatingProfit) },

    { label: 'Investing Category (IFRS 18)', amount: 0, isCategoryHeader: true, ifrsTag: 'IFRS 18.53' },
    { label: 'Investment, Treasury & Other Investing Income', amount: investingIncome, indent: 1, pctOfBase: pctOfRev(investingIncome) },
    { label: 'Profit or Loss before Financing and Income Taxes (EBIT)', amount: profitBeforeFinancingAndTax, isSubtotal: true, ifrsTag: 'IFRS 18 Mandatory Subtotal', pctOfBase: pctOfRev(profitBeforeFinancingAndTax) },

    { label: 'Financing Category (IFRS 18)', amount: 0, isCategoryHeader: true, ifrsTag: 'IFRS 18.60' },
    { label: 'Less: Finance Costs (Borrowings & Leases)', amount: financeCosts, indent: 1, pctOfBase: pctOfRev(financeCosts) },
    { label: 'Profit or Loss before Income Taxes (EBT)', amount: ebt, isSubtotal: true, pctOfBase: pctOfRev(ebt) },

    { label: 'Income Taxes Category (IFRS 18)', amount: 0, isCategoryHeader: true, ifrsTag: 'IFRS 18.67' },
    { label: `Less: Income Tax Expense (${taxRatePct.toFixed(1)}%)`, amount: taxExpense, indent: 1, pctOfBase: pctOfRev(taxExpense) },
    { label: 'Profit or Loss for the Period (Net Profit)', amount: netProfit, isTotal: true, ifrsTag: 'IFRS 18.69', pctOfBase: pctOfRev(netProfit) },
  ];

  const incomeStatement: IncomeStatement = {
    revenueFromOperations,
    otherIncome,
    investingIncome,
    totalRevenue,
    openingInventory: round2(openingInventory),
    purchasesAndDirectCosts: round2(purchasesAndDirectCosts),
    closingInventory,
    cogs,
    grossProfit,
    operatingExpensesExclDep,
    ebitda,
    depreciationAndAmortization,
    operatingProfit,
    profitBeforeFinancingAndTax,
    ebit,
    financeCosts,
    ebt,
    taxExpense,
    netProfit,
    lines: incomeLines,
    revenueBreakdown,
    cogsBreakdown,
    opexBreakdown,
  };

  // ---------------------------------------------------------------------------
  // 3. STATEMENT OF FINANCIAL POSITION / BALANCE SHEET (IFRS 18 COMPLIANT)
  // ---------------------------------------------------------------------------
  shareCapital = round2(shareCapital);
  reservesAndRetainedEarnings = round2(reservesAndRetainedEarnings);
  drawingsDividends = round2(drawingsDividends);
  const totalShareholdersFunds = round2(
    shareCapital + reservesAndRetainedEarnings + netProfit - drawingsDividends
  );

  longTermDebt = round2(longTermDebt);
  otherNonCurrentLiabilities = round2(otherNonCurrentLiabilities);
  const totalNonCurrentLiabilities = round2(longTermDebt + otherNonCurrentLiabilities);

  tradePayables = round2(tradePayables);
  shortTermDebt = round2(shortTermDebt);
  const taxPayable = taxExpense;
  const otherCurrentLiabilities = round2(tbOtherCurrentLiabilities);
  const totalCurrentLiabilities = round2(
    tradePayables +
      shortTermDebt +
      accruedExpenses +
      unearnedRevenue +
      taxPayable +
      otherCurrentLiabilities
  );

  const totalEquityAndLiabilities = round2(
    totalShareholdersFunds + totalNonCurrentLiabilities + totalCurrentLiabilities
  );

  grossFixedAssets = round2(grossFixedAssets);
  const accumulatedDepreciation = round2(tbAccumulatedDepreciation + additionalDep);
  const netFixedAssets = round2(grossFixedAssets - accumulatedDepreciation);
  otherNonCurrentAssets = round2(otherNonCurrentAssets);
  const totalNonCurrentAssets = round2(netFixedAssets + otherNonCurrentAssets);

  grossReceivables = round2(grossReceivables);
  const netReceivables = round2(grossReceivables - badDebtProvision);
  cashAndEquivalents = round2(cashAndEquivalents);
  const otherCurrentAssets = round2(tbOtherCurrentAssets);
  const totalCurrentAssets = round2(
    closingInventory + netReceivables + cashAndEquivalents + prepaidExpenses + otherCurrentAssets
  );

  const totalAssets = round2(totalNonCurrentAssets + totalCurrentAssets);
  const balanceDifference = round2(totalAssets - totalEquityAndLiabilities);
  const isBSBalanced = Math.abs(balanceDifference) < 0.01 && lines.length > 0;

  const assetBase = Math.abs(totalAssets) > 0.01 ? totalAssets : null;
  const pctOfAssets = (v: number) => (assetBase ? round2((v / assetBase) * 100) : null);

  const equityAndLiabilitiesLines: StatementLineItem[] = [
    { label: 'Share Capital', amount: shareCapital, indent: 1, pctOfBase: pctOfAssets(shareCapital) },
    { label: 'Reserves & Opening Retained Earnings', amount: reservesAndRetainedEarnings, indent: 1, pctOfBase: pctOfAssets(reservesAndRetainedEarnings) },
    { label: 'Current Period Profit or Loss', amount: netProfit, indent: 1, pctOfBase: pctOfAssets(netProfit) },
    ...(drawingsDividends !== 0
      ? [{ label: 'Less: Dividends / Drawings Paid', amount: -drawingsDividends, indent: 1, isNegative: true, pctOfBase: pctOfAssets(-drawingsDividends) }]
      : []),
    { label: "Total Equity Attributable to Owners", amount: totalShareholdersFunds, isSubtotal: true, pctOfBase: pctOfAssets(totalShareholdersFunds) },
    { label: 'Long-Term Borrowings & Lease Liabilities', amount: longTermDebt, indent: 1, pctOfBase: pctOfAssets(longTermDebt) },
    ...(otherNonCurrentLiabilities !== 0
      ? [{ label: 'Other Non-Current Liabilities', amount: otherNonCurrentLiabilities, indent: 1, pctOfBase: pctOfAssets(otherNonCurrentLiabilities) }]
      : []),
    { label: 'Total Non-Current Liabilities', amount: totalNonCurrentLiabilities, isSubtotal: true, pctOfBase: pctOfAssets(totalNonCurrentLiabilities) },
    { label: 'Trade and Other Payables', amount: tradePayables, indent: 1, pctOfBase: pctOfAssets(tradePayables) },
    ...(shortTermDebt !== 0
      ? [{ label: 'Short-Term Borrowings / Credit Facilities', amount: shortTermDebt, indent: 1, pctOfBase: pctOfAssets(shortTermDebt) }]
      : []),
    ...(accruedExpenses !== 0
      ? [{ label: 'Accrued Expenses Payable', amount: accruedExpenses, indent: 1, pctOfBase: pctOfAssets(accruedExpenses) }]
      : []),
    ...(unearnedRevenue !== 0
      ? [{ label: 'Contract Liabilities / Unearned Revenue', amount: unearnedRevenue, indent: 1, pctOfBase: pctOfAssets(unearnedRevenue) }]
      : []),
    ...(taxPayable !== 0
      ? [{ label: 'Current Tax Liabilities', amount: taxPayable, indent: 1, pctOfBase: pctOfAssets(taxPayable) }]
      : []),
    ...(otherCurrentLiabilities !== 0
      ? [{ label: 'Other Current Liabilities', amount: otherCurrentLiabilities, indent: 1, pctOfBase: pctOfAssets(otherCurrentLiabilities) }]
      : []),
    { label: 'Total Current Liabilities', amount: totalCurrentLiabilities, isSubtotal: true, pctOfBase: pctOfAssets(totalCurrentLiabilities) },
    { label: 'Total Equity & Liabilities', amount: totalEquityAndLiabilities, isTotal: true, pctOfBase: pctOfAssets(totalEquityAndLiabilities) },
  ];

  const assetsLines: StatementLineItem[] = [
    { label: 'Property, Plant & Equipment (Gross)', amount: grossFixedAssets, indent: 1, pctOfBase: pctOfAssets(grossFixedAssets) },
    { label: 'Less: Accumulated Depreciation', amount: -accumulatedDepreciation, indent: 1, isNegative: true, pctOfBase: pctOfAssets(-accumulatedDepreciation) },
    { label: 'Property, Plant & Equipment (Net)', amount: netFixedAssets, indent: 1, pctOfBase: pctOfAssets(netFixedAssets) },
    ...(otherNonCurrentAssets !== 0
      ? [{ label: 'Intangible & Other Non-Current Assets', amount: otherNonCurrentAssets, indent: 1, pctOfBase: pctOfAssets(otherNonCurrentAssets) }]
      : []),
    { label: 'Total Non-Current Assets', amount: totalNonCurrentAssets, isSubtotal: true, pctOfBase: pctOfAssets(totalNonCurrentAssets) },
    ...(closingInventory !== 0
      ? [{ label: 'Inventories (Closing)', amount: closingInventory, indent: 1, pctOfBase: pctOfAssets(closingInventory) }]
      : []),
    { label: 'Trade Receivables (Net of Loss Allowance)', amount: netReceivables, indent: 1, pctOfBase: pctOfAssets(netReceivables) },
    ...(prepaidExpenses !== 0
      ? [{ label: 'Prepayments & Advances (Adj.)', amount: prepaidExpenses, indent: 1, pctOfBase: pctOfAssets(prepaidExpenses) }]
      : []),
    ...(otherCurrentAssets !== 0
      ? [{ label: 'Other Current Assets', amount: otherCurrentAssets, indent: 1, pctOfBase: pctOfAssets(otherCurrentAssets) }]
      : []),
    { label: 'Cash and Cash Equivalents', amount: cashAndEquivalents, indent: 1, pctOfBase: pctOfAssets(cashAndEquivalents) },
    { label: 'Total Current Assets', amount: totalCurrentAssets, isSubtotal: true, pctOfBase: pctOfAssets(totalCurrentAssets) },
    { label: 'Total Assets', amount: totalAssets, isTotal: true, pctOfBase: pctOfAssets(totalAssets) },
  ];

  const balanceSheet: BalanceSheet = {
    shareCapital,
    reservesAndRetainedEarnings,
    currentYearNetProfit: netProfit,
    lessDrawingsDividends: drawingsDividends,
    totalShareholdersFunds,
    longTermDebt,
    otherNonCurrentLiabilities,
    totalNonCurrentLiabilities,
    tradePayables,
    shortTermDebt,
    accruedExpenses,
    unearnedRevenue,
    taxPayable,
    otherCurrentLiabilities,
    totalCurrentLiabilities,
    totalEquityAndLiabilities,
    grossFixedAssets,
    accumulatedDepreciation,
    netFixedAssets,
    otherNonCurrentAssets,
    totalNonCurrentAssets,
    closingInventory,
    grossReceivables,
    lessBadDebtProvision: badDebtProvision,
    netReceivables,
    cashAndEquivalents,
    prepaidExpenses,
    otherCurrentAssets,
    totalCurrentAssets,
    totalAssets,
    balanceDifference,
    isBalanced: isBSBalanced,
    equityAndLiabilitiesLines,
    assetsLines,
  };

  // ---------------------------------------------------------------------------
  // 4. STATEMENT OF CASH FLOWS (IAS 7 AS AMENDED BY IFRS 18 — INDIRECT METHOD)
  // ---------------------------------------------------------------------------
  const cashFlow = computeCashFlowStatement(incomeStatement, balanceSheet, openingBalances);

  // ---------------------------------------------------------------------------
  // 5. FUND FLOW STATEMENT (WORKING CAPITAL SCHEDULE & SOURCES/APPLICATIONS)
  // ---------------------------------------------------------------------------
  const fundFlow = computeFundFlowStatement(incomeStatement, balanceSheet, openingBalances);

  // ---------------------------------------------------------------------------
  // 6. COMPREHENSIVE RATIO ANALYSIS SUITE
  // ---------------------------------------------------------------------------
  const ratios = computeRatios(
    incomeStatement,
    balanceSheet,
    openingBalances,
    adjustments,
    sym
  );

  // ---------------------------------------------------------------------------
  // 7. MARGINAL COSTING & CVP BASELINE
  // ---------------------------------------------------------------------------
  const marginalCosting = computeMarginalCosting(
    lines,
    incomeStatement,
    adjustments,
    metadata
  );

  // ---------------------------------------------------------------------------
  // 8. ANALYST INSIGHTS (COMMON-SIZE, DUPONT, ALTMAN Z-SCORE)
  // ---------------------------------------------------------------------------
  const commonSizePnL: CommonSizeRow[] = incomeLines
    .filter((l) => !l.isCategoryHeader)
    .map((l) => ({
      label: l.label,
      amount: l.amount,
      pct: l.pctOfBase ?? null,
      isSubtotal: l.isSubtotal,
      isTotal: l.isTotal,
    }));

  const commonSizeBS: CommonSizeRow[] = [
    ...assetsLines.map((l) => ({
      label: l.label,
      amount: l.amount,
      pct: l.pctOfBase ?? null,
      isSubtotal: l.isSubtotal,
      isTotal: l.isTotal,
    })),
    ...equityAndLiabilitiesLines.map((l) => ({
      label: l.label,
      amount: l.amount,
      pct: l.pctOfBase ?? null,
      isSubtotal: l.isSubtotal,
      isTotal: l.isTotal,
    })),
  ];

  const duPont = computeDuPont(incomeStatement, balanceSheet);
  const altmanZ = computeAltmanZScore(incomeStatement, balanceSheet);

  return {
    reconciliation,
    incomeStatement,
    balanceSheet,
    cashFlow,
    fundFlow,
    ratios,
    marginalCosting,
    commonSizePnL,
    commonSizeBS,
    duPont,
    altmanZ,
  };
}

function computeCashFlowStatement(
  pnl: IncomeStatement,
  bs: BalanceSheet,
  ob: OpeningBalances
): CashFlowStatement {
  if (!ob.enabled) {
    // Transparent Single-Period Estimated Cash Bridge (IAS 7 + IFRS 18 starting from Operating Profit)
    const operatingCash = round2(
      pnl.operatingProfit +
        pnl.depreciationAndAmortization +
        bs.accruedExpenses +
        bs.unearnedRevenue -
        bs.prepaidExpenses -
        (bs.closingInventory - pnl.openingInventory)
    );
    const investingCash = round2(pnl.investingIncome);
    const financingCash = round2(-pnl.financeCosts - bs.lessDrawingsDividends);
    const netEstimatedCashFlow = round2(operatingCash + investingCash + financingCash);
    const impliedOpeningCash = round2(bs.cashAndEquivalents - netEstimatedCashFlow);

    return {
      mode: 'estimated_single_period',
      assumptions: [
        'Conforms to IAS 7 as amended by IFRS 18: Indirect Operating Cash Flow starts from Operating Profit; Interest/Investment Income is classified under Investing; Finance Costs & Dividends Paid under Financing.',
        'Prior-period opening balances are not enabled. Enable Opening Balances in Upload & Map for exact comparative working-capital and CapEx cash flows.',
        'Current period tax expense is matched by year-end Current Tax Liability (zero cash tax outflow assumed in single-period bridge).',
      ],
      operatingActivities: [
        { label: 'Operating Profit or Loss (IFRS 18 Starting Point)', amount: pnl.operatingProfit, ifrsTag: 'IAS 7.18(b)' },
        { label: 'Add: Depreciation & Amortization (Non-Cash)', amount: pnl.depreciationAndAmortization, indent: 1 },
        { label: 'Change in Inventories (Opening to Closing)', amount: round2(pnl.openingInventory - bs.closingInventory), indent: 1 },
        { label: 'Year-End Accruals, Contract Liabilities & Prepayments', amount: round2(bs.accruedExpenses + bs.unearnedRevenue - bs.prepaidExpenses), indent: 1 },
        { label: 'Income Taxes Paid (Provisioned at Year-End)', amount: 0, indent: 1 },
        { label: 'Net Cash from Operating Activities (Estimated)', amount: operatingCash, isSubtotal: true },
      ],
      netCashFromOperating: operatingCash,
      investingActivities: [
        { label: 'Purchase of PPE & Intangibles (Requires Opening Balances)', amount: 0, indent: 1 },
        ...(pnl.investingIncome !== 0
          ? [{ label: 'Investment & Interest Income Received (IAS 7.34A)', amount: pnl.investingIncome, indent: 1 }]
          : []),
        { label: 'Net Cash from Investing Activities', amount: investingCash, isSubtotal: true },
      ],
      netCashFromInvesting: investingCash,
      financingActivities: [
        ...(pnl.financeCosts !== 0
          ? [{ label: 'Interest & Finance Costs Paid (IAS 7.34A)', amount: -pnl.financeCosts, indent: 1, isNegative: true }]
          : []),
        ...(bs.lessDrawingsDividends !== 0
          ? [{ label: 'Dividends / Drawings Paid (IAS 7.34A)', amount: -bs.lessDrawingsDividends, indent: 1, isNegative: true }]
          : []),
        { label: 'Net Cash from Financing Activities', amount: financingCash, isSubtotal: true },
      ],
      netCashFromFinancing: financingCash,
      netChangeInCash: netEstimatedCashFlow,
      openingCash: impliedOpeningCash,
      closingCash: bs.cashAndEquivalents,
      reconcilesToBalanceSheet: true,
      reconciliationGap: 0,
    };
  }

  // Full Comparative Indirect Method Cash Flow Statement (IAS 7 as amended by IFRS 18)
  const dReceivables = round2(bs.netReceivables - ob.tradeReceivables);
  const dInventory = round2(bs.closingInventory - ob.inventory);
  const dOtherCA = round2((bs.prepaidExpenses + bs.otherCurrentAssets) - ob.otherCurrentAssets);

  const dPayables = round2(bs.tradePayables - ob.tradePayables);
  const closingOpCLExclTax = round2(
    bs.accruedExpenses + bs.unearnedRevenue + bs.otherCurrentLiabilities
  );
  const dOtherOpCLExclTax = round2(closingOpCLExclTax - ob.otherCurrentLiabilities);
  // Income taxes paid = Current Tax Expense - Increase in Tax Payable (since closing taxPayable = pnl.taxExpense, net cash tax paid = 0 unless adjusted)
  const incomeTaxesPaid = round2(pnl.taxExpense - bs.taxPayable);

  const cfo = round2(
    pnl.operatingProfit +
      pnl.depreciationAndAmortization -
      dReceivables -
      dInventory -
      dOtherCA +
      dPayables +
      dOtherOpCLExclTax -
      incomeTaxesPaid
  );

  // Investing (IAS 7 as amended by IFRS 18): CapEx + Investment/Interest Income Received
  const netCapex = round2(
    bs.totalNonCurrentAssets - ob.netNonCurrentAssets + pnl.depreciationAndAmortization
  );
  const cfi = round2(-netCapex + pnl.investingIncome);

  // Financing (IAS 7 as amended by IFRS 18): Share Capital + Debt Changes - Interest Paid - Dividends Paid
  const dShareCap = round2(bs.shareCapital - ob.shareCapital);
  const dNCL = round2(bs.totalNonCurrentLiabilities - ob.nonCurrentLiabilities);
  const dShortTermDebt = round2(bs.shortTermDebt - ob.shortTermDebt);
  const retainedAdj = round2(bs.reservesAndRetainedEarnings - ob.retainedEarnings);
  const cff = round2(
    dShareCap +
      dNCL +
      dShortTermDebt -
      pnl.financeCosts -
      bs.lessDrawingsDividends +
      retainedAdj
  );

  const netChangeInCash = round2(cfo + cfi + cff);
  const computedClosingCash = round2(ob.cashAndEquivalents + netChangeInCash);
  const reconciliationGap = round2(bs.cashAndEquivalents - computedClosingCash);

  const operatingActivities: StatementLineItem[] = [
    { label: 'Operating Profit or Loss (IFRS 18 Starting Point)', amount: pnl.operatingProfit, ifrsTag: 'IAS 7.18(b)' },
    { label: 'Add: Depreciation & Amortization (Non-Cash)', amount: pnl.depreciationAndAmortization, indent: 1 },
    { label: 'Operating Cash Flow before Working Capital Changes', amount: round2(pnl.operatingProfit + pnl.depreciationAndAmortization), isSubtotal: true },
    { label: '(Increase) / Decrease in Trade Receivables', amount: round2(-dReceivables), indent: 1 },
    { label: '(Increase) / Decrease in Inventories', amount: round2(-dInventory), indent: 1 },
    { label: '(Increase) / Decrease in Prepayments & Other Current Assets', amount: round2(-dOtherCA), indent: 1 },
    { label: 'Increase / (Decrease) in Trade Payables', amount: dPayables, indent: 1 },
    { label: 'Increase / (Decrease) in Accrued & Contract Liabilities', amount: dOtherOpCLExclTax, indent: 1 },
    { label: 'Less: Income Taxes Paid (IAS 7.35)', amount: round2(-incomeTaxesPaid), indent: 1 },
    { label: 'Net Cash from Operating Activities (CFO)', amount: cfo, isSubtotal: true },
  ];

  const investingActivities: StatementLineItem[] = [
    {
      label: netCapex >= 0 ? 'Purchase of PPE & Intangible Assets (CapEx)' : 'Proceeds from Disposal of Non-Current Assets',
      amount: round2(-netCapex),
      indent: 1,
      isNegative: netCapex > 0,
    },
    ...(pnl.investingIncome !== 0
      ? [{ label: 'Interest & Investment Income Received (IAS 7.34A)', amount: pnl.investingIncome, indent: 1 }]
      : []),
    { label: 'Net Cash from Investing Activities (CFI)', amount: cfi, isSubtotal: true },
  ];

  const financingActivities: StatementLineItem[] = [
    ...(dShareCap !== 0 ? [{ label: 'Proceeds from / (Buyback of) Share Capital', amount: dShareCap, indent: 1 }] : []),
    ...(dNCL !== 0 ? [{ label: 'Net Proceeds / (Repayment) of Long-Term Borrowings & Leases', amount: dNCL, indent: 1 }] : []),
    ...(dShortTermDebt !== 0 ? [{ label: 'Net Change in Short-Term Credit Facilities', amount: dShortTermDebt, indent: 1 }] : []),
    ...(pnl.financeCosts !== 0 ? [{ label: 'Interest & Finance Costs Paid (IAS 7.34A)', amount: -pnl.financeCosts, indent: 1, isNegative: true }] : []),
    ...(bs.lessDrawingsDividends !== 0 ? [{ label: 'Dividends / Drawings Paid (IAS 7.34A)', amount: -bs.lessDrawingsDividends, indent: 1, isNegative: true }] : []),
    ...(retainedAdj !== 0 ? [{ label: 'Prior-Period Reserve / Retained Earnings Adjustment', amount: retainedAdj, indent: 1 }] : []),
    { label: 'Net Cash from Financing Activities (CFF)', amount: cff, isSubtotal: true },
  ];

  return {
    mode: 'comparative',
    assumptions: [
      'Prepared in strict conformity with IAS 7 (as amended by IFRS 18): Indirect Operating Cash Flow starts from Operating Profit.',
      'Under IAS 7.34A for general entities, Interest & Investment Income Received is presented in Investing Activities, while Interest Paid & Dividends Paid are presented in Financing Activities.',
      'Net CapEx is derived as Closing Net Non-Current Assets minus Opening Net Non-Current Assets plus Period Depreciation.',
    ],
    operatingActivities,
    netCashFromOperating: cfo,
    investingActivities,
    netCashFromInvesting: cfi,
    financingActivities,
    netCashFromFinancing: cff,
    netChangeInCash,
    openingCash: round2(ob.cashAndEquivalents),
    closingCash: computedClosingCash,
    reconcilesToBalanceSheet: Math.abs(reconciliationGap) < 0.05,
    reconciliationGap,
  };
}

function computeFundFlowStatement(
  pnl: IncomeStatement,
  bs: BalanceSheet,
  ob: OpeningBalances
): FundFlowStatement {
  const closingOtherCA = round2(bs.prepaidExpenses + bs.otherCurrentAssets);
  const closingOtherCL = round2(
    bs.accruedExpenses + bs.unearnedRevenue + bs.taxPayable + bs.otherCurrentLiabilities
  );

  const openingCA = ob.enabled
    ? {
        cash: ob.cashAndEquivalents,
        rec: ob.tradeReceivables,
        inv: ob.inventory,
        other: ob.otherCurrentAssets,
      }
    : {
        cash: 0,
        rec: 0,
        inv: pnl.openingInventory,
        other: 0,
      };

  const openingCL = ob.enabled
    ? {
        pay: ob.tradePayables,
        stDebt: ob.shortTermDebt,
        other: ob.otherCurrentLiabilities,
      }
    : { pay: 0, stDebt: 0, other: 0 };

  const makeAssetRow = (item: string, opening: number, closing: number): WorkingCapitalRow => {
    const diff = round2(closing - opening);
    return {
      item,
      group: 'Current Assets',
      opening: round2(opening),
      closing: round2(closing),
      increaseInWC: diff > 0 ? diff : 0,
      decreaseInWC: diff < 0 ? Math.abs(diff) : 0,
    };
  };

  const makeLiabRow = (item: string, opening: number, closing: number): WorkingCapitalRow => {
    const diff = round2(closing - opening);
    // Increase in CL decreases WC; decrease in CL increases WC
    return {
      item,
      group: 'Current Liabilities',
      opening: round2(opening),
      closing: round2(closing),
      increaseInWC: diff < 0 ? Math.abs(diff) : 0,
      decreaseInWC: diff > 0 ? diff : 0,
    };
  };

  const workingCapitalSchedule: WorkingCapitalRow[] = [
    makeAssetRow('Cash & Cash Equivalents', openingCA.cash, bs.cashAndEquivalents),
    makeAssetRow('Trade Receivables (Net)', openingCA.rec, bs.netReceivables),
    makeAssetRow('Inventory', openingCA.inv, bs.closingInventory),
    makeAssetRow('Prepaid & Other Current Assets', openingCA.other, closingOtherCA),
    makeLiabRow('Trade Payables', openingCL.pay, bs.tradePayables),
    makeLiabRow('Short-Term Debt / Working Capital Line', openingCL.stDebt, bs.shortTermDebt),
    makeLiabRow('Accrued, Tax & Other Current Liabilities', openingCL.other, closingOtherCL),
  ];

  const totalOpeningCA = round2(openingCA.cash + openingCA.rec + openingCA.inv + openingCA.other);
  const totalClosingCA = bs.totalCurrentAssets;
  const totalOpeningCL = round2(openingCL.pay + openingCL.stDebt + openingCL.other);
  const totalClosingCL = bs.totalCurrentLiabilities;

  const openingNWC = round2(totalOpeningCA - totalOpeningCL);
  const closingNWC = round2(totalClosingCA - totalClosingCL);
  const netChangeInWC = round2(closingNWC - openingNWC);

  // Statement of Sources & Applications of Funds
  const fundsFromOperations = round2(pnl.netProfit + pnl.depreciationAndAmortization);
  const dShareCap = ob.enabled ? round2(bs.shareCapital - ob.shareCapital) : 0;
  const dNCL = ob.enabled ? round2(bs.totalNonCurrentLiabilities - ob.nonCurrentLiabilities) : 0;
  const netCapex = ob.enabled
    ? round2(bs.totalNonCurrentAssets - ob.netNonCurrentAssets + pnl.depreciationAndAmortization)
    : 0;
  const retainedAdj = ob.enabled ? round2(bs.reservesAndRetainedEarnings - ob.retainedEarnings) : 0;

  const sources: StatementLineItem[] = [];
  const applications: StatementLineItem[] = [];

  if (fundsFromOperations >= 0) {
    sources.push({ label: 'Funds from Operations (Net Profit + Depreciation)', amount: fundsFromOperations });
  } else {
    applications.push({ label: 'Funds Lost in Operations', amount: Math.abs(fundsFromOperations) });
  }

  if (dShareCap > 0) sources.push({ label: 'Issue of Share Capital', amount: dShareCap });
  else if (dShareCap < 0) applications.push({ label: 'Buyback / Reduction of Share Capital', amount: Math.abs(dShareCap) });

  if (dNCL > 0) sources.push({ label: 'Long-Term Borrowings Raised', amount: dNCL });
  else if (dNCL < 0) applications.push({ label: 'Repayment of Long-Term Debt', amount: Math.abs(dNCL) });

  if (netCapex < 0) sources.push({ label: 'Sale of Non-Current Assets', amount: Math.abs(netCapex) });
  else if (netCapex > 0) applications.push({ label: 'Purchase of Non-Current Assets (CapEx)', amount: netCapex });

  if (bs.lessDrawingsDividends > 0) {
    applications.push({ label: 'Dividends / Drawings Paid', amount: bs.lessDrawingsDividends });
  }

  if (retainedAdj > 0) sources.push({ label: 'Prior-Period Reserve Adjustment', amount: retainedAdj });
  else if (retainedAdj < 0) applications.push({ label: 'Prior-Period Reserve Reduction', amount: Math.abs(retainedAdj) });

  if (ob.enabled) {
    if (netChangeInWC > 0) {
      applications.push({ label: 'Net Increase in Working Capital', amount: netChangeInWC, isSubtotal: true });
    } else if (netChangeInWC < 0) {
      sources.push({ label: 'Net Decrease in Working Capital', amount: Math.abs(netChangeInWC), isSubtotal: true });
    }
  } else {
    // Single-period balancing line showing net funds retained in working capital
    const surplus = round2(
      sources.reduce((s, x) => s + x.amount, 0) - applications.reduce((s, x) => s + x.amount, 0)
    );
    if (surplus >= 0) {
      applications.push({ label: 'Net Funds Retained in Working Capital / Assets', amount: surplus, isSubtotal: true });
    } else {
      sources.push({ label: 'Net Working Capital Funding Drawn', amount: Math.abs(surplus), isSubtotal: true });
    }
  }

  const totalSources = round2(sources.reduce((s, x) => s + x.amount, 0));
  const totalApplications = round2(applications.reduce((s, x) => s + x.amount, 0));

  return {
    hasPriorPeriod: ob.enabled,
    workingCapitalSchedule,
    totalOpeningCA,
    totalClosingCA,
    totalOpeningCL,
    totalClosingCL,
    openingNWC,
    closingNWC,
    netChangeInWC,
    sourcesOfFunds: sources,
    totalSources,
    applicationsOfFunds: applications,
    totalApplications,
    isBalanced: Math.abs(totalSources - totalApplications) < 0.05,
  };
}

function scoreHealth(
  val: number | null,
  healthyCond: (v: number) => boolean,
  cautionCond: (v: number) => boolean
): RatioHealth {
  if (val === null || !Number.isFinite(val)) return 'N/A';
  if (healthyCond(val)) return 'Healthy';
  if (cautionCond(val)) return 'Caution';
  return 'Risk';
}

function computeRatios(
  pnl: IncomeStatement,
  bs: BalanceSheet,
  ob: OpeningBalances,
  adj: YearEndAdjustments,
  sym: string
): FinancialRatio[] {
  const totalDebt = round2(bs.longTermDebt + bs.shortTermDebt + bs.otherNonCurrentLiabilities);
  const totalLiabilities = round2(bs.totalNonCurrentLiabilities + bs.totalCurrentLiabilities);
  const capitalEmployed = round2(bs.totalAssets - bs.totalCurrentLiabilities);
  const netWorkingCapital = round2(bs.totalCurrentAssets - bs.totalCurrentLiabilities);

  const avgInventory =
    pnl.openingInventory > 0 && bs.closingInventory > 0
      ? (pnl.openingInventory + bs.closingInventory) / 2
      : bs.closingInventory || pnl.openingInventory;

  const avgReceivables =
    ob.enabled && ob.tradeReceivables > 0
      ? (ob.tradeReceivables + bs.netReceivables) / 2
      : bs.netReceivables;

  const avgPayables =
    ob.enabled && ob.tradePayables > 0
      ? (ob.tradePayables + bs.tradePayables) / 2
      : bs.tradePayables;

  const avgEquity =
    ob.enabled && ob.shareCapital + ob.retainedEarnings > 0
      ? (ob.shareCapital + ob.retainedEarnings + bs.totalShareholdersFunds) / 2
      : bs.totalShareholdersFunds;

  const avgAssets =
    ob.enabled && ob.netNonCurrentAssets + ob.cashAndEquivalents + ob.tradeReceivables + ob.inventory + ob.otherCurrentAssets > 0
      ? (ob.netNonCurrentAssets + ob.cashAndEquivalents + ob.tradeReceivables + ob.inventory + ob.otherCurrentAssets + bs.totalAssets) / 2
      : bs.totalAssets;

  // Liquidity
  const currentRatio = safeDiv(bs.totalCurrentAssets, bs.totalCurrentLiabilities);
  const quickAssets = round2(bs.totalCurrentAssets - bs.closingInventory - bs.prepaidExpenses);
  const quickRatio = safeDiv(quickAssets, bs.totalCurrentLiabilities);
  const cashRatio = safeDiv(bs.cashAndEquivalents, bs.totalCurrentLiabilities);

  // Profitability (consistent with IFRS 18 Common-Size base: Revenue from Operations)
  const revBase = Math.abs(pnl.revenueFromOperations) > 0.01 ? pnl.revenueFromOperations : pnl.totalRevenue;
  const grossMargin = safeDiv(pnl.grossProfit * 100, revBase);
  const operatingMargin = safeDiv(pnl.operatingProfit * 100, revBase);
  const ebitdaMargin = safeDiv(pnl.ebitda * 100, revBase);
  const netMargin = safeDiv(pnl.netProfit * 100, revBase);
  const roe = avgEquity > 0 ? safeDiv(pnl.netProfit * 100, avgEquity) : null;
  const roa = avgAssets > 0 ? safeDiv(pnl.netProfit * 100, avgAssets) : null;
  const roce = capitalEmployed > 0 ? safeDiv(pnl.ebit * 100, capitalEmployed) : null;

  // Solvency
  const debtToEquity = bs.totalShareholdersFunds > 0 ? safeDiv(totalDebt, bs.totalShareholdersFunds) : null;
  const debtToAssets = safeDiv(totalLiabilities, bs.totalAssets);
  const proprietaryRatio = safeDiv(bs.totalShareholdersFunds * 100, bs.totalAssets);
  const interestCoverage = pnl.financeCosts > 0 ? safeDiv(pnl.ebit, pnl.financeCosts) : null;
  const debtServiceDenom = pnl.financeCosts + (Number(adj.annualPrincipalRepayment) || 0);
  const dscr = debtServiceDenom > 0 ? safeDiv(pnl.ebitda - pnl.taxExpense, debtServiceDenom) : null;

  // Efficiency
  const invTurnover = avgInventory > 0 && pnl.cogs > 0 ? safeDiv(pnl.cogs, avgInventory) : null;
  const dio = invTurnover && invTurnover > 0 ? 365 / invTurnover : null;
  const recTurnover = avgReceivables > 0 && pnl.totalRevenue > 0 ? safeDiv(pnl.totalRevenue, avgReceivables) : null;
  const dso = recTurnover && recTurnover > 0 ? 365 / recTurnover : null;
  const payTurnover = avgPayables > 0 && pnl.cogs > 0 ? safeDiv(pnl.cogs, avgPayables) : null;
  const dpo = payTurnover && payTurnover > 0 ? 365 / payTurnover : null;
  const wcTurnover = netWorkingCapital > 0 ? safeDiv(pnl.totalRevenue, netWorkingCapital) : null;
  const fixedAssetTurnover = bs.netFixedAssets > 0 ? safeDiv(pnl.totalRevenue, bs.netFixedAssets) : null;
  const totalAssetTurnover = avgAssets > 0 ? safeDiv(pnl.totalRevenue, avgAssets) : null;
  const ccc = dio !== null || dso !== null || dpo !== null
    ? (dio ?? 0) + (dso ?? 0) - (dpo ?? 0)
    : null;

  const fmtX = (v: number | null) => (v === null ? 'N/A' : `${v.toFixed(2)}x`);
  const fmtP = (v: number | null) => (v === null ? 'N/A' : `${v.toFixed(1)}%`);
  const fmtD = (v: number | null) => (v === null ? 'N/A' : `${Math.round(v)} days`);
  const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

  return [
    // LIQUIDITY
    {
      id: 'current-ratio',
      name: 'Current Ratio',
      category: 'Liquidity',
      formula: 'Current Assets ÷ Current Liabilities',
      value: currentRatio,
      formattedValue: fmtX(currentRatio),
      unit: 'x',
      health: scoreHealth(currentRatio, (v) => v >= 1.5, (v) => v >= 1.0),
      benchmark: '1.5x – 2.5x',
      interpretation:
        currentRatio === null
          ? 'No current liabilities recorded to evaluate short-term liquidity coverage.'
          : currentRatio >= 1.5
            ? `Strong short-term buffer with ${currentRatio.toFixed(2)}x current assets covering near-term obligations.`
            : currentRatio >= 1.0
              ? 'Adequate near-term liquidity, though working capital headroom is modest.'
              : 'Short-term obligations exceed current assets, signaling immediate liquidity stress.',
      radarScore: currentRatio !== null ? clamp100((currentRatio / 2.5) * 100) : 0,
    },
    {
      id: 'quick-ratio',
      name: 'Quick (Acid-Test) Ratio',
      category: 'Liquidity',
      formula: '(Current Assets − Inventory − Prepaids) ÷ Current Liabilities',
      value: quickRatio,
      formattedValue: fmtX(quickRatio),
      unit: 'x',
      health: scoreHealth(quickRatio, (v) => v >= 1.0, (v) => v >= 0.75),
      benchmark: '≥ 1.0x',
      interpretation:
        quickRatio === null
          ? 'Unable to compute acid-test coverage without current liabilities.'
          : quickRatio >= 1.0
            ? 'Liquid assets alone fully cover current liabilities without relying on inventory liquidation.'
            : 'Quick assets fall short of current liabilities; monitor receivable collection speed closely.',
      radarScore: quickRatio !== null ? clamp100((quickRatio / 1.8) * 100) : 0,
    },
    {
      id: 'cash-ratio',
      name: 'Cash Ratio',
      category: 'Liquidity',
      formula: 'Cash & Equivalents ÷ Current Liabilities',
      value: cashRatio,
      formattedValue: fmtX(cashRatio),
      unit: 'x',
      health: scoreHealth(cashRatio, (v) => v >= 0.5, (v) => v >= 0.2),
      benchmark: '≥ 0.50x',
      interpretation:
        cashRatio === null
          ? 'No current liabilities present.'
          : cashRatio >= 0.5
            ? `Healthy immediate cash cushion covering ${(cashRatio * 100).toFixed(0)}% of current liabilities.`
            : 'Low pure-cash reserve relative to short-term liabilities; rely on receivables conversion.',
      radarScore: cashRatio !== null ? clamp100((cashRatio / 1.0) * 100) : 0,
    },
    {
      id: 'net-working-capital',
      name: 'Net Working Capital',
      category: 'Liquidity',
      formula: 'Current Assets − Current Liabilities',
      value: netWorkingCapital,
      formattedValue: formatCurrency(netWorkingCapital, sym, { compact: true }),
      unit: 'currency',
      health: scoreHealth(netWorkingCapital, (v) => v > 0, (v) => v === 0),
      benchmark: 'Positive',
      interpretation:
        netWorkingCapital > 0
          ? `Positive operating liquidity surplus of ${formatCurrency(netWorkingCapital, sym)} available to fund growth.`
          : 'Negative net working capital indicates current liabilities exceed current assets.',
      radarScore: netWorkingCapital > 0 ? 85 : 25,
    },

    // PROFITABILITY
    {
      id: 'gross-margin',
      name: 'Gross Profit Margin',
      category: 'Profitability',
      formula: '(Gross Profit ÷ Revenue from Operations) × 100',
      value: grossMargin,
      formattedValue: fmtP(grossMargin),
      unit: '%',
      health: scoreHealth(grossMargin, (v) => v >= 35, (v) => v >= 20),
      benchmark: '≥ 35%',
      interpretation:
        grossMargin === null
          ? 'Revenue is zero; gross margin cannot be evaluated.'
          : grossMargin >= 35
            ? `Strong unit economics retaining ${grossMargin.toFixed(1)}% of operating revenue after direct production costs.`
            : grossMargin >= 20
              ? 'Moderate gross profitability; watch raw material inflation and pricing power.'
              : 'Compressed gross margin limits capacity to absorb fixed overhead.',
      radarScore: grossMargin !== null ? clamp100((grossMargin / 60) * 100) : 0,
    },
    {
      id: 'ebitda-margin',
      name: 'EBITDA Margin',
      category: 'Profitability',
      formula: '(EBITDA ÷ Revenue from Operations) × 100',
      value: ebitdaMargin,
      formattedValue: fmtP(ebitdaMargin),
      unit: '%',
      health: scoreHealth(ebitdaMargin, (v) => v >= 18, (v) => v >= 10),
      benchmark: '≥ 18%',
      interpretation:
        ebitdaMargin === null
          ? 'Revenue required to calculate EBITDA margin.'
          : ebitdaMargin >= 18
            ? `Robust operating cash-earning efficiency at ${ebitdaMargin.toFixed(1)}% of operating revenue.`
            : 'Operating overhead absorbs a significant share of gross profit before capital charges.',
      radarScore: ebitdaMargin !== null ? clamp100((ebitdaMargin / 35) * 100) : 0,
    },
    {
      id: 'operating-margin',
      name: 'Operating Profit Margin (IFRS 18)',
      category: 'Profitability',
      formula: '(Operating Profit ÷ Revenue from Operations) × 100',
      value: operatingMargin,
      formattedValue: fmtP(operatingMargin),
      unit: '%',
      health: scoreHealth(operatingMargin, (v) => v >= 14, (v) => v >= 7),
      benchmark: '≥ 14%',
      interpretation:
        operatingMargin === null
          ? 'Revenue required to calculate operating margin.'
          : operatingMargin >= 14
            ? `Core operations convert ${operatingMargin.toFixed(1)}% of revenue into IFRS 18 operating profit.`
            : 'Core operating profitability is below institutional targets; review SG&A efficiency.',
      radarScore: operatingMargin !== null ? clamp100((operatingMargin / 28) * 100) : 0,
    },
    {
      id: 'net-margin',
      name: 'Net Profit Margin',
      category: 'Profitability',
      formula: '(Net Profit ÷ Revenue from Operations) × 100',
      value: netMargin,
      formattedValue: fmtP(netMargin),
      unit: '%',
      health: scoreHealth(netMargin, (v) => v >= 10, (v) => v >= 4),
      benchmark: '≥ 10%',
      interpretation:
        netMargin === null
          ? 'Revenue required to compute net margin.'
          : netMargin >= 10
            ? `Strong bottom-line conversion with ${netMargin.toFixed(1)}% of every revenue dollar reaching shareholders.`
            : netMargin >= 0
              ? 'Thin bottom-line margin; financing or operating costs weigh on net profitability.'
              : 'Net loss incurred in the reporting period; cost restructuring required.',
      radarScore: netMargin !== null ? clamp100((netMargin / 22) * 100) : 0,
    },
    {
      id: 'roe',
      name: 'Return on Equity (ROE)',
      category: 'Profitability',
      formula: '(Net Profit ÷ Average Equity) × 100',
      value: roe,
      formattedValue: fmtP(roe),
      unit: '%',
      health: scoreHealth(roe, (v) => v >= 15, (v) => v >= 8),
      benchmark: '≥ 15%',
      interpretation:
        roe === null
          ? 'Equity is zero or negative; ROE is not meaningful.'
          : roe >= 15
            ? `Compelling shareholder value creation generating ${roe.toFixed(1)}% return on equity capital.`
            : 'Return on equity is moderate; inspect DuPont levers (margin, turnover, leverage).',
      radarScore: roe !== null ? clamp100((roe / 30) * 100) : 0,
    },
    {
      id: 'roa',
      name: 'Return on Assets (ROA)',
      category: 'Profitability',
      formula: '(Net Profit ÷ Average Total Assets) × 100',
      value: roa,
      formattedValue: fmtP(roa),
      unit: '%',
      health: scoreHealth(roa, (v) => v >= 8, (v) => v >= 4),
      benchmark: '≥ 8%',
      interpretation:
        roa === null
          ? 'Total assets are zero.'
          : roa >= 8
            ? `Efficient asset deployment generating ${roa.toFixed(1)}% net return on total balance sheet assets.`
            : 'Asset base yields modest net return; evaluate fixed asset utilization and margins.',
      radarScore: roa !== null ? clamp100((roa / 18) * 100) : 0,
    },
    {
      id: 'roce',
      name: 'Return on Capital Employed (ROCE)',
      category: 'Profitability',
      formula: '(EBIT ÷ Capital Employed) × 100',
      value: roce,
      formattedValue: fmtP(roce),
      unit: '%',
      health: scoreHealth(roce, (v) => v >= 15, (v) => v >= 9),
      benchmark: '≥ 15%',
      interpretation:
        roce === null
          ? 'Capital employed is non-positive.'
          : roce >= 15
            ? `Operating return of ${roce.toFixed(1)}% comfortably exceeds typical weighted cost of capital.`
            : 'ROCE suggests limited spread over long-term capital funding costs.',
      radarScore: roce !== null ? clamp100((roce / 30) * 100) : 0,
    },

    // SOLVENCY & LEVERAGE
    {
      id: 'debt-to-equity',
      name: 'Debt-to-Equity Ratio',
      category: 'Solvency',
      formula: 'Total Financial Debt ÷ Shareholders\' Equity',
      value: debtToEquity,
      formattedValue: fmtX(debtToEquity),
      unit: 'x',
      health: scoreHealth(debtToEquity, (v) => v <= 1.0, (v) => v <= 2.0),
      benchmark: '≤ 1.0x',
      interpretation:
        debtToEquity === null
          ? 'Negative or zero equity prevents meaningful debt-to-equity ratio.'
          : debtToEquity <= 1.0
            ? `Conservative capital structure with ${debtToEquity.toFixed(2)}x debt per dollar of equity.`
            : debtToEquity <= 2.0
              ? 'Moderate financial leverage; monitor refinancing risk and interest coverage.'
              : 'High leverage elevates financial distress risk during earnings downturns.',
      radarScore: debtToEquity !== null ? clamp100(100 - (debtToEquity / 2.5) * 100) : 0,
    },
    {
      id: 'debt-to-assets',
      name: 'Debt-to-Assets Ratio',
      category: 'Solvency',
      formula: 'Total Liabilities ÷ Total Assets',
      value: debtToAssets,
      formattedValue: debtToAssets !== null ? `${(debtToAssets * 100).toFixed(1)}%` : 'N/A',
      unit: '%',
      health: scoreHealth(debtToAssets, (v) => v <= 0.5, (v) => v <= 0.7),
      benchmark: '≤ 50%',
      interpretation:
        debtToAssets === null
          ? 'Total assets are zero.'
          : debtToAssets <= 0.5
            ? `Balanced funding profile with ${(debtToAssets * 100).toFixed(1)}% of assets financed via liabilities.`
            : 'Majority of assets are funded by creditors rather than equity holders.',
      radarScore: debtToAssets !== null ? clamp100((1 - debtToAssets) * 100) : 0,
    },
    {
      id: 'proprietary-ratio',
      name: 'Proprietary Ratio',
      category: 'Solvency',
      formula: '(Shareholders\' Equity ÷ Total Assets) × 100',
      value: proprietaryRatio,
      formattedValue: fmtP(proprietaryRatio),
      unit: '%',
      health: scoreHealth(proprietaryRatio, (v) => v >= 50, (v) => v >= 30),
      benchmark: '≥ 50%',
      interpretation:
        proprietaryRatio === null
          ? 'Total assets are zero.'
          : proprietaryRatio >= 50
            ? `Shareholders fund ${proprietaryRatio.toFixed(1)}% of total assets, offering strong creditor protection.`
            : 'Lower equity cushion leaves creditors more exposed to asset value fluctuations.',
      radarScore: proprietaryRatio !== null ? clamp100(proprietaryRatio) : 0,
    },
    {
      id: 'interest-coverage',
      name: 'Interest Coverage Ratio',
      category: 'Solvency',
      formula: 'EBIT ÷ Finance Costs',
      value: interestCoverage,
      formattedValue: fmtX(interestCoverage),
      unit: 'x',
      health: scoreHealth(interestCoverage, (v) => v >= 4.0, (v) => v >= 2.0),
      benchmark: '≥ 4.0x',
      interpretation:
        interestCoverage === null
          ? 'Zero interest expense recorded — no debt-servicing burden.'
          : interestCoverage >= 4.0
            ? `Operating earnings cover interest charges ${interestCoverage.toFixed(2)} times over.`
            : interestCoverage >= 2.0
              ? 'Adequate interest coverage, though earnings volatility could tighten headroom.'
              : 'Interest burden is dangerously high relative to operating profit.',
      radarScore: interestCoverage !== null ? clamp100((interestCoverage / 10) * 100) : 100,
    },
    {
      id: 'dscr',
      name: 'Debt Service Coverage (DSCR)',
      category: 'Solvency',
      formula: '(EBITDA − Tax) ÷ (Interest + Principal Repayment)',
      value: dscr,
      formattedValue: fmtX(dscr),
      unit: 'x',
      health: scoreHealth(dscr, (v) => v >= 1.5, (v) => v >= 1.1),
      benchmark: '≥ 1.5x',
      interpretation:
        dscr === null
          ? 'No debt service obligations (interest or principal repayment) entered.'
          : dscr >= 1.5
            ? `Cash earnings comfortably cover total annual debt service at ${dscr.toFixed(2)}x.`
            : 'Tight debt service coverage; add annual principal schedule in Adjustments to refine.',
      radarScore: dscr !== null ? clamp100((dscr / 3.0) * 100) : 100,
    },

    // EFFICIENCY / ACTIVITY
    {
      id: 'inventory-turnover',
      name: 'Inventory Turnover & DIO',
      category: 'Efficiency',
      formula: 'COGS ÷ Avg Inventory (DIO = 365 ÷ Turnover)',
      value: invTurnover,
      formattedValue: invTurnover !== null && dio !== null ? `${invTurnover.toFixed(2)}x (${Math.round(dio)}d)` : 'N/A',
      unit: 'x',
      health: scoreHealth(invTurnover, (v) => v >= 6.0, (v) => v >= 3.5),
      benchmark: '≥ 6.0x (≤ 60d)',
      interpretation:
        invTurnover === null
          ? 'Not applicable (service/software business or zero inventory balance).'
          : `Inventory cycles ${invTurnover.toFixed(2)} times per year, averaging ${Math.round(dio ?? 0)} days held before sale.`,
      radarScore: invTurnover !== null ? clamp100((invTurnover / 10) * 100) : 80,
    },
    {
      id: 'receivables-turnover',
      name: 'Receivables Turnover & DSO',
      category: 'Efficiency',
      formula: 'Revenue ÷ Avg Receivables (DSO = 365 ÷ Turnover)',
      value: recTurnover,
      formattedValue: recTurnover !== null && dso !== null ? `${recTurnover.toFixed(2)}x (${Math.round(dso)}d)` : 'N/A',
      unit: 'x',
      health: scoreHealth(dso, (v) => v <= 45, (v) => v <= 70),
      benchmark: '≤ 45 days DSO',
      interpretation:
        recTurnover === null
          ? 'No trade receivables balance to assess collections.'
          : `Customers settle invoices in an average of ${Math.round(dso ?? 0)} days (${recTurnover.toFixed(2)}x annual turnover).`,
      radarScore: dso !== null ? clamp100(100 - (dso / 100) * 100) : 80,
    },
    {
      id: 'payables-turnover',
      name: 'Payables Turnover & DPO',
      category: 'Efficiency',
      formula: 'COGS ÷ Avg Payables (DPO = 365 ÷ Turnover)',
      value: payTurnover,
      formattedValue: payTurnover !== null && dpo !== null ? `${payTurnover.toFixed(2)}x (${Math.round(dpo)}d)` : 'N/A',
      unit: 'x',
      health: scoreHealth(dpo, (v) => v >= 30 && v <= 75, (v) => v >= 15 && v <= 95),
      benchmark: '30 – 75 days DPO',
      interpretation:
        payTurnover === null
          ? 'No trade payables recorded.'
          : `Suppliers are paid in ${Math.round(dpo ?? 0)} days on average (${payTurnover.toFixed(2)}x turnover).`,
      radarScore: dpo !== null ? clamp100((dpo / 75) * 100) : 70,
    },
    {
      id: 'working-capital-turnover',
      name: 'Working Capital Turnover',
      category: 'Efficiency',
      formula: 'Total Revenue ÷ Net Working Capital',
      value: wcTurnover,
      formattedValue: fmtX(wcTurnover),
      unit: 'x',
      health: scoreHealth(wcTurnover, (v) => v >= 4.0, (v) => v >= 2.0),
      benchmark: '≥ 4.0x',
      interpretation:
        wcTurnover === null
          ? 'Negative or zero working capital prevents turnover calculation.'
          : `Each dollar of net working capital generates ${sym}${wcTurnover.toFixed(2)} in annual sales.`,
      radarScore: wcTurnover !== null ? clamp100((wcTurnover / 8) * 100) : 40,
    },
    {
      id: 'fixed-asset-turnover',
      name: 'Fixed Asset Turnover',
      category: 'Efficiency',
      formula: 'Total Revenue ÷ Net Fixed Assets',
      value: fixedAssetTurnover,
      formattedValue: fmtX(fixedAssetTurnover),
      unit: 'x',
      health: scoreHealth(fixedAssetTurnover, (v) => v >= 1.5, (v) => v >= 0.8),
      benchmark: '≥ 1.5x',
      interpretation:
        fixedAssetTurnover === null
          ? 'No net fixed assets recorded.'
          : `Fixed asset base generates ${fixedAssetTurnover.toFixed(2)}x its carrying value in revenue.`,
      radarScore: fixedAssetTurnover !== null ? clamp100((fixedAssetTurnover / 3) * 100) : 75,
    },
    {
      id: 'total-asset-turnover',
      name: 'Total Asset Turnover',
      category: 'Efficiency',
      formula: 'Total Revenue ÷ Average Total Assets',
      value: totalAssetTurnover,
      formattedValue: fmtX(totalAssetTurnover),
      unit: 'x',
      health: scoreHealth(totalAssetTurnover, (v) => v >= 1.0, (v) => v >= 0.6),
      benchmark: '≥ 1.0x',
      interpretation:
        totalAssetTurnover === null
          ? 'Total assets are zero.'
          : `Company produces ${sym}${totalAssetTurnover.toFixed(2)} of revenue for every ${sym}1 of total assets.`,
      radarScore: totalAssetTurnover !== null ? clamp100((totalAssetTurnover / 2) * 100) : 0,
    },
    {
      id: 'cash-conversion-cycle',
      name: 'Cash Conversion Cycle (CCC)',
      category: 'Efficiency',
      formula: 'DIO + DSO − DPO',
      value: ccc,
      formattedValue: fmtD(ccc),
      unit: 'days',
      health: scoreHealth(ccc, (v) => v <= 45, (v) => v <= 80),
      benchmark: '≤ 45 days',
      interpretation:
        ccc === null
          ? 'Insufficient working capital activity data to compute cash conversion cycle.'
          : ccc <= 45
            ? `Cash invested in operations returns in ${Math.round(ccc)} days — disciplined working capital cycle.`
            : `Working capital remains tied up for ${Math.round(ccc)} days; accelerate collections or optimize inventory.`,
      radarScore: ccc !== null ? clamp100(100 - (Math.max(0, ccc) / 120) * 100) : 70,
    },
  ];
}

export function computeMarginalCosting(
  lines: TrialBalanceLine[],
  pnl: IncomeStatement,
  adjustments: YearEndAdjustments,
  metadata: CompanyMetadata
): MarginalCostingBase {
  let variableCosts = 0;
  let fixedCosts = 0;
  const variableBreakdown: { name: string; amount: number }[] = [];
  const fixedBreakdown: { name: string; amount: number }[] = [];

  for (const line of lines) {
    if (
      line.category !== 'Direct Costs / COGS' &&
      line.category !== 'Indirect Operating Expenses' &&
      line.category !== 'Finance Costs'
    ) {
      continue;
    }

    const netDr = round2((Number(line.debit) || 0) - (Number(line.credit) || 0));
    if (Math.abs(netDr) < 0.01) continue;

    if (line.costBehavior === 'Variable') {
      variableCosts += netDr;
      variableBreakdown.push({ name: line.accountName, amount: netDr });
    } else if (line.costBehavior === 'Semi-Variable') {
      const varPct = Math.max(0, Math.min(100, line.semiVariablePct ?? 50)) / 100;
      const vPart = round2(netDr * varPct);
      const fPart = round2(netDr - vPart);
      variableCosts += vPart;
      fixedCosts += fPart;
      variableBreakdown.push({ name: `${line.accountName} (${Math.round(varPct * 100)}% Var.)`, amount: vPart });
      fixedBreakdown.push({ name: `${line.accountName} (${Math.round((1 - varPct) * 100)}% Fix.)`, amount: fPart });
    } else {
      fixedCosts += netDr;
      fixedBreakdown.push({ name: line.accountName, amount: netDr });
    }
  }

  // Apply year-end adjustments consistently to match EBT:
  // Closing inventory reduces variable COGS
  if (adjustments.closingInventory > 0) {
    variableCosts -= adjustments.closingInventory;
    variableBreakdown.push({ name: 'Less: Closing Inventory Adjustment', amount: -adjustments.closingInventory });
  }

  // Additional depreciation is Fixed
  const extraDep = round2(pnl.depreciationAndAmortization - lines
    .filter((l) => l.subType === 'depreciation_amortization')
    .reduce((s, l) => s + ((Number(l.debit) || 0) - (Number(l.credit) || 0)), 0));
  if (Math.abs(extraDep) > 0.01) {
    fixedCosts += extraDep;
    fixedBreakdown.push({ name: 'Year-End Depreciation Adjustment', amount: extraDep });
  }

  // Accrued/Prepaid/Bad Debt net adjustment -> Fixed overhead
  const netOpexAdj = round2(
    (Number(adjustments.accruedExpenses) || 0) -
      (Number(adjustments.prepaidExpenses) || 0) +
      (Number(adjustments.badDebtProvision) || 0)
  );
  if (Math.abs(netOpexAdj) > 0.01) {
    fixedCosts += netOpexAdj;
    fixedBreakdown.push({ name: 'Year-End Accrual / Prepaid / Provision Adj.', amount: netOpexAdj });
  }

  const sales = pnl.totalRevenue;
  variableCosts = round2(Math.max(0, variableCosts));
  fixedCosts = round2(Math.max(0, fixedCosts));
  const contributionMargin = round2(sales - variableCosts);
  const profit = round2(contributionMargin - fixedCosts);

  const pvRatio = safeDiv(contributionMargin, sales);
  const pvRatioPct = pvRatio !== null ? round2(pvRatio * 100) : null;

  const breakEvenSales = pvRatio !== null && pvRatio > 0 ? round2(fixedCosts / pvRatio) : null;
  const unitPrice = Number(metadata.unitPrice) || 0;
  const breakEvenUnits =
    breakEvenSales !== null && unitPrice > 0 ? Math.ceil(breakEvenSales / unitPrice) : null;

  const marginOfSafetyValue = breakEvenSales !== null ? round2(sales - breakEvenSales) : null;
  const marginOfSafetyPct =
    marginOfSafetyValue !== null && sales > 0 ? round2((marginOfSafetyValue / sales) * 100) : null;

  const targetProfit = Math.max(0, Number(metadata.targetProfit) || 0);
  const salesForTargetProfit =
    pvRatio !== null && pvRatio > 0 ? round2((fixedCosts + targetProfit) / pvRatio) : null;
  const unitsForTargetProfit =
    salesForTargetProfit !== null && unitPrice > 0 ? Math.ceil(salesForTargetProfit / unitPrice) : null;

  return {
    sales,
    variableCosts,
    contributionMargin,
    fixedCosts,
    profit,
    pvRatioPct,
    breakEvenSales,
    breakEvenUnits,
    marginOfSafetyValue,
    marginOfSafetyPct,
    salesForTargetProfit,
    unitsForTargetProfit,
    variableBreakdown,
    fixedBreakdown,
  };
}

export function computeCVPSensitivity(
  base: MarginalCostingBase,
  inputs: SensitivityInputs
): SensitivityResult {
  const priceFactor = 1 + inputs.sellingPriceDeltaPct / 100;
  const varCostFactor = 1 + inputs.variableCostDeltaPct / 100;
  const fixedCostFactor = 1 + inputs.fixedCostDeltaPct / 100;
  const volFactor = 1 + inputs.salesVolumeDeltaPct / 100;

  const simSales = round2(Math.max(0, base.sales * priceFactor * volFactor));
  const simVariable = round2(Math.max(0, base.variableCosts * varCostFactor * volFactor));
  const simFixed = round2(Math.max(0, base.fixedCosts * fixedCostFactor));
  const simContribution = round2(simSales - simVariable);
  const simProfit = round2(simContribution - simFixed);

  const pvRatio = safeDiv(simContribution, simSales);
  const pvRatioPct = pvRatio !== null ? round2(pvRatio * 100) : null;
  const breakEvenSales = pvRatio !== null && pvRatio > 0 ? round2(simFixed / pvRatio) : null;

  const effectiveUnitPrice = inputs.unitPrice > 0 ? inputs.unitPrice * priceFactor : 0;
  const breakEvenUnits =
    breakEvenSales !== null && effectiveUnitPrice > 0
      ? Math.ceil(breakEvenSales / effectiveUnitPrice)
      : null;

  const marginOfSafetyValue = breakEvenSales !== null ? round2(simSales - breakEvenSales) : null;
  const marginOfSafetyPct =
    marginOfSafetyValue !== null && simSales > 0
      ? round2((marginOfSafetyValue / simSales) * 100)
      : null;

  const salesForTargetProfit =
    pvRatio !== null && pvRatio > 0
      ? round2((simFixed + Math.max(0, inputs.targetProfit)) / pvRatio)
      : null;
  const unitsForTargetProfit =
    salesForTargetProfit !== null && effectiveUnitPrice > 0
      ? Math.ceil(salesForTargetProfit / effectiveUnitPrice)
      : null;

  const simulated: MarginalCostingBase = {
    sales: simSales,
    variableCosts: simVariable,
    contributionMargin: simContribution,
    fixedCosts: simFixed,
    profit: simProfit,
    pvRatioPct,
    breakEvenSales,
    breakEvenUnits,
    marginOfSafetyValue,
    marginOfSafetyPct,
    salesForTargetProfit,
    unitsForTargetProfit,
    variableBreakdown: base.variableBreakdown,
    fixedBreakdown: base.fixedBreakdown,
  };

  // Build CVP Break-Even chart series across 0% to 150% of simulated volume
  const chartData: CVPChartPoint[] = [];
  const steps = [0, 25, 50, 75, 100, 125, 150];
  for (const pct of steps) {
    const scale = pct / 100;
    const rev = round2(simSales * scale);
    const vCost = round2(simVariable * scale);
    const tCost = round2(simFixed + vCost);
    chartData.push({
      volumePct: pct,
      salesLabel: `${pct}%`,
      revenue: rev,
      variableCost: vCost,
      fixedCost: simFixed,
      totalCost: tCost,
    });
  }

  return {
    simulated,
    profitDelta: round2(simProfit - base.profit),
    pvRatioDelta:
      pvRatioPct !== null && base.pvRatioPct !== null
        ? round2(pvRatioPct - base.pvRatioPct)
        : null,
    bepDelta:
      breakEvenSales !== null && base.breakEvenSales !== null
        ? round2(breakEvenSales - base.breakEvenSales)
        : null,
    mosDelta:
      marginOfSafetyValue !== null && base.marginOfSafetyValue !== null
        ? round2(marginOfSafetyValue - base.marginOfSafetyValue)
        : null,
    chartData,
  };
}

function computeDuPont(pnl: IncomeStatement, bs: BalanceSheet): DuPontAnalysis {
  const netMargin = safeDiv(pnl.netProfit, pnl.totalRevenue);
  const assetTurnover = safeDiv(pnl.totalRevenue, bs.totalAssets);
  const equityMultiplier =
    bs.totalShareholdersFunds > 0 ? safeDiv(bs.totalAssets, bs.totalShareholdersFunds) : null;

  const roe3Step =
    netMargin !== null && assetTurnover !== null && equityMultiplier !== null
      ? netMargin * assetTurnover * equityMultiplier * 100
      : null;

  const taxBurden = Math.abs(pnl.ebt) > 0.01 ? safeDiv(pnl.netProfit, pnl.ebt) : null;
  const interestBurden = Math.abs(pnl.ebit) > 0.01 ? safeDiv(pnl.ebt, pnl.ebit) : null;
  const operatingMargin = safeDiv(pnl.ebit, pnl.totalRevenue);

  const roe5Step =
    taxBurden !== null &&
    interestBurden !== null &&
    operatingMargin !== null &&
    assetTurnover !== null &&
    equityMultiplier !== null
      ? taxBurden * interestBurden * operatingMargin * assetTurnover * equityMultiplier * 100
      : null;

  let primaryDriver = 'Balanced across profitability, asset efficiency, and capital structure.';
  if (netMargin !== null && assetTurnover !== null && equityMultiplier !== null) {
    if (netMargin * 100 >= 15 && equityMultiplier <= 2.2) {
      primaryDriver = 'High net profit margin is the primary engine of ROE with prudent leverage.';
    } else if (assetTurnover >= 1.5) {
      primaryDriver = 'Strong asset turnover velocity drives equity returns.';
    } else if (equityMultiplier > 2.5) {
      primaryDriver = 'Financial leverage (high equity multiplier) magnifies ROE—monitor solvency closely.';
    }
  }

  return {
    netProfitMarginPct: netMargin !== null ? round2(netMargin * 100) : null,
    assetTurnover: assetTurnover !== null ? round2(assetTurnover) : null,
    equityMultiplier: equityMultiplier !== null ? round2(equityMultiplier) : null,
    roe3StepPct: roe3Step !== null ? round2(roe3Step) : null,
    taxBurden: taxBurden !== null ? round2(taxBurden) : null,
    interestBurden: interestBurden !== null ? round2(interestBurden) : null,
    operatingMarginPct: operatingMargin !== null ? round2(operatingMargin * 100) : null,
    roe5StepPct: roe5Step !== null ? round2(roe5Step) : null,
    primaryDriver,
  };
}

function computeAltmanZScore(pnl: IncomeStatement, bs: BalanceSheet): AltmanZScore {
  // Altman Z'-Score for private / non-public firms (uses Book Value of Equity):
  // Z' = 0.717*X1 + 0.847*X2 + 3.107*X3 + 0.420*X4 + 0.998*X5
  const totalAssets = bs.totalAssets;
  const totalLiabilities = round2(bs.totalNonCurrentLiabilities + bs.totalCurrentLiabilities);

  if (totalAssets <= 0) {
    return {
      x1WorkingCapitalToAssets: null,
      x2RetainedEarningsToAssets: null,
      x3EbitToAssets: null,
      x4EquityToLiabilities: null,
      x5SalesToAssets: null,
      zScore: null,
      zone: 'N/A',
      explanation: 'Positive Total Assets are required to compute the Altman Z-Score.',
    };
  }

  const workingCapital = bs.totalCurrentAssets - bs.totalCurrentLiabilities;
  const cumulativeRetainedEarnings = bs.reservesAndRetainedEarnings + pnl.netProfit - bs.lessDrawingsDividends;

  const x1 = workingCapital / totalAssets;
  const x2 = cumulativeRetainedEarnings / totalAssets;
  const x3 = pnl.ebit / totalAssets;
  // Cap X4 if liabilities are zero to avoid infinity while honoring debt-free strength
  const x4 = totalLiabilities > 0 ? bs.totalShareholdersFunds / totalLiabilities : 5.0;
  const x5 = pnl.totalRevenue / totalAssets;

  const z = round2(0.717 * x1 + 0.847 * x2 + 3.107 * x3 + 0.42 * x4 + 0.998 * x5);

  let zone: AltmanZScore['zone'] = 'Grey';
  let explanation = '';
  if (z > 2.9) {
    zone = 'Safe';
    explanation = `Z'-Score of ${z.toFixed(2)} exceeds the 2.90 threshold, indicating low insolvency risk and solid balance sheet resilience.`;
  } else if (z >= 1.23) {
    zone = 'Grey';
    explanation = `Z'-Score of ${z.toFixed(2)} sits in the 1.23–2.90 Grey Zone; maintain vigilance on liquidity, leverage, and operating margins.`;
  } else {
    zone = 'Distress';
    explanation = `Z'-Score of ${z.toFixed(2)} falls below 1.23 (Distress Zone), signaling elevated financial risk requiring urgent liquidity or capital intervention.`;
  }

  return {
    x1WorkingCapitalToAssets: round2(x1),
    x2RetainedEarningsToAssets: round2(x2),
    x3EbitToAssets: round2(x3),
    x4EquityToLiabilities: round2(x4),
    x5SalesToAssets: round2(x5),
    zScore: z,
    zone,
    explanation,
  };
}
