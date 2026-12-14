export type AccountCategory =
  | 'Revenue'
  | 'Direct Costs / COGS'
  | 'Indirect Operating Expenses'
  | 'Finance Costs'
  | 'Non-Current Assets'
  | 'Current Assets'
  | 'Equity'
  | 'Non-Current Liabilities'
  | 'Current Liabilities';

export const ACCOUNT_CATEGORIES: AccountCategory[] = [
  'Revenue',
  'Direct Costs / COGS',
  'Indirect Operating Expenses',
  'Finance Costs',
  'Non-Current Assets',
  'Current Assets',
  'Equity',
  'Non-Current Liabilities',
  'Current Liabilities',
];

export type AccountSubType =
  | 'operating_revenue'
  | 'other_income'
  | 'opening_inventory'
  | 'purchases'
  | 'direct_expense'
  | 'operating_expense'
  | 'depreciation_amortization'
  | 'finance_cost'
  | 'fixed_asset_gross'
  | 'accumulated_depreciation'
  | 'intangible_other_nca'
  | 'cash_and_equivalents'
  | 'trade_receivables'
  | 'other_current_asset'
  | 'share_capital'
  | 'retained_earnings'
  | 'drawings_dividends'
  | 'long_term_debt'
  | 'other_ncl'
  | 'trade_payables'
  | 'short_term_debt'
  | 'other_current_liability'
  | 'suspense';

export type CostBehavior = 'Fixed' | 'Variable' | 'Semi-Variable' | 'N/A';

export const COST_BEHAVIORS: CostBehavior[] = [
  'Variable',
  'Fixed',
  'Semi-Variable',
  'N/A',
];

export interface TrialBalanceLine {
  id: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  priorDebit?: number;
  priorCredit?: number;
  category: AccountCategory;
  subType: AccountSubType;
  costBehavior: CostBehavior;
  /** Percentage of semi-variable cost treated as variable (default 50) */
  semiVariablePct?: number;
  notes?: string;
}

export interface YearEndAdjustments {
  closingInventory: number;
  additionalDepreciation: number;
  depreciationRatePct: number;
  useDepreciationRate: boolean;
  accruedExpenses: number;
  prepaidExpenses: number;
  unearnedRevenue: number;
  badDebtProvision: number;
  corporateTaxRatePct: number;
  annualPrincipalRepayment: number;
}

export interface OpeningBalances {
  enabled: boolean;
  cashAndEquivalents: number;
  tradeReceivables: number;
  inventory: number;
  otherCurrentAssets: number;
  netNonCurrentAssets: number;
  tradePayables: number;
  shortTermDebt: number;
  otherCurrentLiabilities: number;
  nonCurrentLiabilities: number;
  shareCapital: number;
  retainedEarnings: number;
}

export interface CompanyMetadata {
  companyName: string;
  reportingPeriod: string;
  currencySymbol: string;
  currencyCode: string;
  unitPrice: number;
  targetProfit: number;
}

export interface ReconciliationSummary {
  totalDebits: number;
  totalCredits: number;
  variance: number; // totalDebits - totalCredits
  isBalanced: boolean;
  lineCount: number;
  hasComparativePeriod: boolean;
}

export interface StatementLineItem {
  label: string;
  amount: number;
  priorAmount?: number;
  isSubtotal?: boolean;
  isTotal?: boolean;
  isNegative?: boolean;
  isCategoryHeader?: boolean;
  ifrsTag?: string;
  indent?: number;
  pctOfBase?: number | null;
}

export interface IncomeStatement {
  revenueFromOperations: number;
  otherIncome: number;
  investingIncome: number;
  totalRevenue: number;
  openingInventory: number;
  purchasesAndDirectCosts: number;
  closingInventory: number;
  cogs: number;
  grossProfit: number;
  operatingExpensesExclDep: number;
  ebitda: number;
  depreciationAndAmortization: number;
  operatingProfit: number; // IFRS 18 Mandatory Subtotal 1
  profitBeforeFinancingAndTax: number; // IFRS 18 Mandatory Subtotal 2 (EBIT)
  ebit: number;
  financeCosts: number;
  ebt: number;
  taxExpense: number;
  netProfit: number;
  lines: StatementLineItem[];
  revenueBreakdown: { name: string; amount: number }[];
  cogsBreakdown: { name: string; amount: number }[];
  opexBreakdown: { name: string; amount: number }[];
}

export interface BalanceSheet {
  // Equity & Liabilities
  shareCapital: number;
  reservesAndRetainedEarnings: number;
  currentYearNetProfit: number;
  lessDrawingsDividends: number;
  totalShareholdersFunds: number;

  longTermDebt: number;
  otherNonCurrentLiabilities: number;
  totalNonCurrentLiabilities: number;

  tradePayables: number;
  shortTermDebt: number;
  accruedExpenses: number;
  unearnedRevenue: number;
  taxPayable: number;
  otherCurrentLiabilities: number;
  totalCurrentLiabilities: number;

  totalEquityAndLiabilities: number;

  // Assets
  grossFixedAssets: number;
  accumulatedDepreciation: number;
  netFixedAssets: number;
  otherNonCurrentAssets: number;
  totalNonCurrentAssets: number;

  closingInventory: number;
  grossReceivables: number;
  lessBadDebtProvision: number;
  netReceivables: number;
  cashAndEquivalents: number;
  prepaidExpenses: number;
  otherCurrentAssets: number;
  totalCurrentAssets: number;

  totalAssets: number;
  balanceDifference: number;
  isBalanced: boolean;

  equityAndLiabilitiesLines: StatementLineItem[];
  assetsLines: StatementLineItem[];
}

export interface CashFlowStatement {
  mode: 'comparative' | 'estimated_single_period';
  assumptions: string[];
  operatingActivities: StatementLineItem[];
  netCashFromOperating: number;
  investingActivities: StatementLineItem[];
  netCashFromInvesting: number;
  financingActivities: StatementLineItem[];
  netCashFromFinancing: number;
  netChangeInCash: number;
  openingCash: number;
  closingCash: number;
  reconcilesToBalanceSheet: boolean;
  reconciliationGap: number;
}

export interface WorkingCapitalRow {
  item: string;
  group: 'Current Assets' | 'Current Liabilities';
  opening: number;
  closing: number;
  increaseInWC: number;
  decreaseInWC: number;
}

export interface FundFlowStatement {
  hasPriorPeriod: boolean;
  workingCapitalSchedule: WorkingCapitalRow[];
  totalOpeningCA: number;
  totalClosingCA: number;
  totalOpeningCL: number;
  totalClosingCL: number;
  openingNWC: number;
  closingNWC: number;
  netChangeInWC: number;
  sourcesOfFunds: StatementLineItem[];
  totalSources: number;
  applicationsOfFunds: StatementLineItem[];
  totalApplications: number;
  isBalanced: boolean;
}

export type RatioCategory = 'Liquidity' | 'Profitability' | 'Solvency' | 'Efficiency';
export type RatioHealth = 'Healthy' | 'Caution' | 'Risk' | 'N/A';

export interface FinancialRatio {
  id: string;
  name: string;
  category: RatioCategory;
  formula: string;
  value: number | null;
  formattedValue: string;
  unit: 'x' | '%' | 'days' | 'currency';
  health: RatioHealth;
  benchmark: string;
  interpretation: string;
  radarScore: number; // 0-100 normalized for radar visualization
}

export interface MarginalCostingBase {
  sales: number;
  variableCosts: number;
  contributionMargin: number;
  fixedCosts: number;
  profit: number;
  pvRatioPct: number | null;
  breakEvenSales: number | null;
  breakEvenUnits: number | null;
  marginOfSafetyValue: number | null;
  marginOfSafetyPct: number | null;
  salesForTargetProfit: number | null;
  unitsForTargetProfit: number | null;
  variableBreakdown: { name: string; amount: number }[];
  fixedBreakdown: { name: string; amount: number }[];
}

export interface SensitivityInputs {
  sellingPriceDeltaPct: number;
  variableCostDeltaPct: number;
  fixedCostDeltaPct: number;
  salesVolumeDeltaPct: number;
  targetProfit: number;
  unitPrice: number;
}

export interface CVPChartPoint {
  volumePct: number;
  salesLabel: string;
  revenue: number;
  totalCost: number;
  fixedCost: number;
  variableCost: number;
}

export interface SensitivityResult {
  simulated: MarginalCostingBase;
  profitDelta: number;
  pvRatioDelta: number | null;
  bepDelta: number | null;
  mosDelta: number | null;
  chartData: CVPChartPoint[];
}

export interface CommonSizeRow {
  label: string;
  amount: number;
  pct: number | null;
  isSubtotal?: boolean;
  isTotal?: boolean;
}

export interface DuPontAnalysis {
  // 3-step
  netProfitMarginPct: number | null;
  assetTurnover: number | null;
  equityMultiplier: number | null;
  roe3StepPct: number | null;
  // 5-step
  taxBurden: number | null; // Net Income / EBT
  interestBurden: number | null; // EBT / EBIT
  operatingMarginPct: number | null; // EBIT / Revenue
  roe5StepPct: number | null;
  primaryDriver: string;
}

export interface AltmanZScore {
  x1WorkingCapitalToAssets: number | null;
  x2RetainedEarningsToAssets: number | null;
  x3EbitToAssets: number | null;
  x4EquityToLiabilities: number | null;
  x5SalesToAssets: number | null;
  zScore: number | null;
  zone: 'Safe' | 'Grey' | 'Distress' | 'N/A';
  explanation: string;
}

export interface ExecutiveCommentary {
  headline: string;
  executiveOverview: string;
  keyStrengths: string[];
  redFlagsAndRisks: string[];
  workingCapitalEfficiency: string;
  profitabilityDrivers: string[];
  strategicRecommendations: {
    priority: 'Immediate' | 'Near-Term' | 'Strategic';
    action: string;
    expectedImpact: string;
  }[];
  generatedAt: string;
}

export interface ComputedFinancialPackage {
  reconciliation: ReconciliationSummary;
  incomeStatement: IncomeStatement;
  balanceSheet: BalanceSheet;
  cashFlow: CashFlowStatement;
  fundFlow: FundFlowStatement;
  ratios: FinancialRatio[];
  marginalCosting: MarginalCostingBase;
  commonSizePnL: CommonSizeRow[];
  commonSizeBS: CommonSizeRow[];
  duPont: DuPontAnalysis;
  altmanZ: AltmanZScore;
}

export type DataSource = 'sample' | 'uploaded' | 'manual' | 'blank';

export interface IngestedTrialBalancePayload {
  lines: TrialBalanceLine[];
  detectedCurrencySymbol?: string;
  detectedCurrencyCode?: string;
  hasExplicitCurrency?: boolean;
  detectedCompanyName?: string;
  detectedPeriod?: string;
  sourceLabel: string;
  sourceFileName?: string;
}

