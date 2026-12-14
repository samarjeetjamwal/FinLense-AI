import type {
  AccountCategory,
  AccountSubType,
  CostBehavior,
} from '../types/financial';

export interface ClassificationResult {
  category: AccountCategory;
  subType: AccountSubType;
  costBehavior: CostBehavior;
  semiVariablePct?: number;
}

interface ClassificationRule {
  pattern: RegExp;
  category: AccountCategory;
  subType: AccountSubType;
  costBehavior: CostBehavior;
  semiVariablePct?: number;
  preferCredit?: boolean;
  preferDebit?: boolean;
}

const RULES: ClassificationRule[] = [
  // Suspense
  {
    pattern: /\bsuspense\b/i,
    category: 'Current Assets',
    subType: 'suspense',
    costBehavior: 'N/A',
  },
  // Accumulated Depreciation (must check before fixed assets & depreciation expense)
  {
    pattern: /accumulated\s+dep|accum\.?\s+dep|provision\s+for\s+dep|dep\.?\s+reserve|accumulated\s+amort/i,
    category: 'Non-Current Assets',
    subType: 'accumulated_depreciation',
    costBehavior: 'N/A',
  },
  // Depreciation & Amortization Expense
  {
    pattern: /\bdepreciation\b|\bamortization\b|\bamortisation\b/i,
    category: 'Indirect Operating Expenses',
    subType: 'depreciation_amortization',
    costBehavior: 'Fixed',
  },
  // Drawings / Dividends
  {
    pattern: /\bdrawings?\b|\bdividends?\s+paid\b|\binterim\s+dividend\b|\bowner\s+withdraw/i,
    category: 'Equity',
    subType: 'drawings_dividends',
    costBehavior: 'N/A',
  },
  // Opening Stock / Opening Inventory
  {
    pattern: /opening\s+(stock|inventory)|beginning\s+(stock|inventory)|inventory\s*\(opening\)|stock\s+at\s+(start|beginning)/i,
    category: 'Direct Costs / COGS',
    subType: 'opening_inventory',
    costBehavior: 'Variable',
  },
  // Purchases / Direct Materials / COGS
  {
    pattern: /\bpurchases?\b|raw\s+material|cost\s+of\s+(goods|sales|revenue)|direct\s+(material|labour|labor|wages|cost|expense)|factory\s+(wages|power|fuel|consumables)|carriage\s+inward|freight\s+inward|manufacturing\s+expense|subcontract|packaging\s+material|cloud\s+hosting|server\s+infrastructure|payment\s+processing\s+fee/i,
    category: 'Direct Costs / COGS',
    subType: 'purchases',
    costBehavior: 'Variable',
  },
  // Sales / Revenue
  {
    pattern: /\bsales\b|\brevenue\b|\bturnover\b|service\s+income|subscription\s+income|consulting\s+fees?\s+earned|fees\s+earned|commission\s+received|saas\s+arr/i,
    category: 'Revenue',
    subType: 'operating_revenue',
    costBehavior: 'N/A',
  },
  // Sales Returns / Discounts Allowed (contra-revenue)
  {
    pattern: /sales\s+return|returns?\s+inward|discount\s+allowed/i,
    category: 'Revenue',
    subType: 'operating_revenue',
    costBehavior: 'N/A',
  },
  // Interest / Other Income
  {
    pattern: /interest\s+(income|received|earned)|dividend\s+received|other\s+income|misc\.?\s+income|rental\s+income|gain\s+on\s+sale/i,
    category: 'Revenue',
    subType: 'other_income',
    costBehavior: 'N/A',
  },
  // Finance Costs
  {
    pattern: /interest\s+(expense|on|paid|charges)|finance\s+cost|borrowing\s+cost|loan\s+interest|debenture\s+interest|bank\s+interest|bond\s+interest/i,
    category: 'Finance Costs',
    subType: 'finance_cost',
    costBehavior: 'Fixed',
  },
  // Cash & Bank
  {
    pattern: /\bcash\b|\bbank\b|petty\s+cash|checking\s+account|savings\s+account|money\s+market|cash\s+equivalent/i,
    category: 'Current Assets',
    subType: 'cash_and_equivalents',
    costBehavior: 'N/A',
  },
  // Trade Receivables
  {
    pattern: /accounts?\s+receivable|trade\s+receivable|sundry\s+debtors?|\bdebtors?\b|bills?\s+receivable|customer\s+receivable/i,
    category: 'Current Assets',
    subType: 'trade_receivables',
    costBehavior: 'N/A',
  },
  // Inventory (if generic inventory line in TB -> treat as Opening Stock for Trading A/C unless clearly current asset)
  {
    pattern: /\binventory\b|\bmerchandise\s+stock\b|\bstock\s+in\s+trade\b/i,
    category: 'Direct Costs / COGS',
    subType: 'opening_inventory',
    costBehavior: 'Variable',
  },
  // Prepaid / Other Current Assets
  {
    pattern: /prepaid|advance\s+tax|input\s+gst|vat\s+receivable|short[\s-]term\s+investment|marketable\s+securit|security\s+deposit|accrued\s+income|other\s+current\s+asset/i,
    category: 'Current Assets',
    subType: 'other_current_asset',
    costBehavior: 'N/A',
  },
  // Fixed Assets / PPE
  {
    pattern: /\bland\b|\bbuilding|\bplant\b|\bmachinery\b|\bequipment\b|\bvehicles?\b|\bfurniture\b|\bfixtures?\b|\bcomputers?\b|\bproperty\b|\bppe\b|leasehold\s+improvement|office\s+equipment|motor\s+car/i,
    category: 'Non-Current Assets',
    subType: 'fixed_asset_gross',
    costBehavior: 'N/A',
  },
  // Intangible & Other Non-Current Assets
  {
    pattern: /\bgoodwill\b|\bpatents?\b|\btrademarks?\b|\bsoftware\b|intangible|long[\s-]term\s+investment|capital\s+work\s+in\s+progress|deferred\s+tax\s+asset/i,
    category: 'Non-Current Assets',
    subType: 'intangible_other_nca',
    costBehavior: 'N/A',
  },
  // Share Capital / Owner Equity
  {
    pattern: /share\s+capital|common\s+stock|equity\s+capital|paid[\s-]in\s+capital|owner'?s?\s+capital|capital\s+account|issued\s+capital|preferred\s+stock/i,
    category: 'Equity',
    subType: 'share_capital',
    costBehavior: 'N/A',
  },
  // Retained Earnings / Reserves
  {
    pattern: /retained\s+earnings?|general\s+reserve|reserves?\s+(&|and)\s+surplus|accumulated\s+profit|profit\s+(&|and)\s+loss\s+(a\/c|appropriation)|share\s+premium|capital\s+reserve/i,
    category: 'Equity',
    subType: 'retained_earnings',
    costBehavior: 'N/A',
  },
  // Non-Current Liabilities / Long-Term Debt
  {
    pattern: /long[\s-]term\s+(loan|debt|borrowing)|term\s+loan|mortgage|debentures?|bonds?\s+payable|notes?\s+payable\s*\(long|lease\s+liability|deferred\s+tax\s+liab|bank\s+loan/i,
    category: 'Non-Current Liabilities',
    subType: 'long_term_debt',
    costBehavior: 'N/A',
  },
  // Short-Term Debt / Bank Overdraft
  {
    pattern: /short[\s-]term\s+(loan|debt|borrowing)|bank\s+overdraft|cash\s+credit|line\s+of\s+credit|working\s+capital\s+loan|current\s+portion\s+of/i,
    category: 'Current Liabilities',
    subType: 'short_term_debt',
    costBehavior: 'N/A',
  },
  // Trade Payables
  {
    pattern: /accounts?\s+payable|trade\s+payable|sundry\s+creditors?|\bcreditors?\b|bills?\s+payable|vendor\s+payable/i,
    category: 'Current Liabilities',
    subType: 'trade_payables',
    costBehavior: 'N/A',
  },
  // Other Current Liabilities
  {
    pattern: /accrued\s+(expense|liab|wages|salary)|outstanding\s+expense|unearned\s+revenue|deferred\s+revenue|tax\s+payable|gst\s+payable|vat\s+payable|tds\s+payable|payroll\s+liab|provision\s+for\s+tax|other\s+current\s+liab/i,
    category: 'Current Liabilities',
    subType: 'other_current_liability',
    costBehavior: 'N/A',
  },
  // Variable Operating Expenses
  {
    pattern: /sales\s+commission|carriage\s+outward|freight\s+outward|delivery\s+expense|shipping\s+expense|distribution\s+cost|royalty|affiliate\s+payout|transaction\s+fee/i,
    category: 'Indirect Operating Expenses',
    subType: 'operating_expense',
    costBehavior: 'Variable',
  },
  // Semi-Variable Operating Expenses
  {
    pattern: /utilities|electricity|power\s+(&|and)\s+water|repairs?\s+(&|and)\s+maintenance|maintenance|marketing|advertising|promotion|customer\s+acquisition|travel|telephone|internet|selling\s+expense/i,
    category: 'Indirect Operating Expenses',
    subType: 'operating_expense',
    costBehavior: 'Semi-Variable',
    semiVariablePct: 50,
  },
  // Fixed Operating Expenses
  {
    pattern: /\brent\b|\bsalaries?\b|\bwages\b|payroll|staff\s+cost|employee\s+benefit|insurance|audit\s+fee|legal|professional\s+fee|consulting|office\s+expense|printing|stationery|software\s+subscription|saas\s+tools|admin|general\s+expense|rates?\s+(&|and)\s+taxes|bank\s+charges|bad\s+debt|research\s+(&|and)\s+development|r&d/i,
    category: 'Indirect Operating Expenses',
    subType: 'operating_expense',
    costBehavior: 'Fixed',
  },
];

export function classifyAccountDeterministic(
  accountName: string,
  debit: number,
  credit: number,
  accountCode = ''
): ClassificationResult {
  const name = accountName.trim();

  // Check explicit name rules first
  for (const rule of RULES) {
    if (rule.pattern.test(name)) {
      // Disambiguate "Bank Overdraft" or credit bank balance
      if (rule.subType === 'cash_and_equivalents' && credit > debit && /overdraft|od|cc/i.test(name)) {
        return {
          category: 'Current Liabilities',
          subType: 'short_term_debt',
          costBehavior: 'N/A',
        };
      }
      return {
        category: rule.category,
        subType: rule.subType,
        costBehavior: rule.costBehavior,
        semiVariablePct: rule.semiVariablePct,
      };
    }
  }

  // Fallback by standard Chart of Accounts numeric prefixes (1xxx Assets, 2xxx Liab, 3xxx Equity, 4xxx Rev, 5xxx COGS, 6xxx-7xxx Opex, 8xxx Finance)
  const codeNum = accountCode.replace(/[^0-9]/g, '');
  if (codeNum.length >= 3) {
    const first = codeNum[0];
    if (first === '1') {
      return {
        category: Number(codeNum) >= 1500 ? 'Non-Current Assets' : 'Current Assets',
        subType: Number(codeNum) >= 1500 ? 'fixed_asset_gross' : 'other_current_asset',
        costBehavior: 'N/A',
      };
    }
    if (first === '2') {
      return {
        category: Number(codeNum) >= 2500 ? 'Non-Current Liabilities' : 'Current Liabilities',
        subType: Number(codeNum) >= 2500 ? 'long_term_debt' : 'other_current_liability',
        costBehavior: 'N/A',
      };
    }
    if (first === '3') {
      return {
        category: 'Equity',
        subType: 'retained_earnings',
        costBehavior: 'N/A',
      };
    }
    if (first === '4') {
      return {
        category: 'Revenue',
        subType: 'operating_revenue',
        costBehavior: 'N/A',
      };
    }
    if (first === '5') {
      return {
        category: 'Direct Costs / COGS',
        subType: 'purchases',
        costBehavior: 'Variable',
      };
    }
    if (first === '6' || first === '7') {
      return {
        category: 'Indirect Operating Expenses',
        subType: 'operating_expense',
        costBehavior: 'Fixed',
      };
    }
    if (first === '8') {
      return {
        category: 'Finance Costs',
        subType: 'finance_cost',
        costBehavior: 'Fixed',
      };
    }
  }

  // Final fallback based on debit/credit side
  if (credit > debit) {
    return {
      category: 'Current Liabilities',
      subType: 'other_current_liability',
      costBehavior: 'N/A',
    };
  }
  return {
    category: 'Indirect Operating Expenses',
    subType: 'operating_expense',
    costBehavior: 'Fixed',
  };
}

export function defaultSubTypeForCategory(category: AccountCategory): AccountSubType {
  switch (category) {
    case 'Revenue':
      return 'operating_revenue';
    case 'Direct Costs / COGS':
      return 'purchases';
    case 'Indirect Operating Expenses':
      return 'operating_expense';
    case 'Finance Costs':
      return 'finance_cost';
    case 'Non-Current Assets':
      return 'fixed_asset_gross';
    case 'Current Assets':
      return 'other_current_asset';
    case 'Equity':
      return 'retained_earnings';
    case 'Non-Current Liabilities':
      return 'long_term_debt';
    case 'Current Liabilities':
      return 'other_current_liability';
  }
}

export function defaultCostBehaviorForCategory(category: AccountCategory): CostBehavior {
  switch (category) {
    case 'Direct Costs / COGS':
      return 'Variable';
    case 'Indirect Operating Expenses':
    case 'Finance Costs':
      return 'Fixed';
    default:
      return 'N/A';
  }
}
