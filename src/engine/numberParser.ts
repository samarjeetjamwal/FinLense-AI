/**
 * Robust financial number parser supporting:
 * - Standard international commas (1,234,567.89)
 * - Indian numbering format (12,34,567.89)
 * - Parentheses for negatives: (45,000.50)
 * - Leading/trailing minus signs: -45000, 45000-
 * - Currency symbols & codes: $, ₹, Rs., INR, USD, €, £, ¥, AED, GBP, EUR
 * - Debit/Credit suffixes: "12,500 Dr", "4,200 Cr", "DR 12500"
 * - Dash/blank zeros: "-", "—", "nil", "N/A"
 */

export interface ParsedAmount {
  value: number;
  side?: 'debit' | 'credit';
  currencySymbol?: string;
}

export interface CurrencyOption {
  code: string;
  symbol: string;
  shortLabel: string;
  label: string;
}

export const SUPPORTED_CURRENCIES: CurrencyOption[] = [
  { code: 'USD', symbol: '$', shortLabel: 'USD ($)', label: 'USD ($) — US Dollar' },
  { code: 'INR', symbol: '₹', shortLabel: 'INR (₹)', label: 'INR (₹) — Indian Rupee' },
  { code: 'EUR', symbol: '€', shortLabel: 'EUR (€)', label: 'EUR (€) — Euro' },
  { code: 'KES', symbol: 'KSh', shortLabel: 'KES (KSh)', label: 'KES (KSh) — Kenyan Shilling' },
  { code: 'GBP', symbol: '£', shortLabel: 'GBP (£)', label: 'GBP (£) — British Pound' },
  { code: 'AED', symbol: 'AED', shortLabel: 'AED', label: 'AED — UAE Dirham' },
];

const CURRENCY_REGEX = /(?:KShs?\.?|KES|₹|Rs\.?|INR|USD|\$|EUR|€|GBP|£|JPY|¥|AED|AUD|CAD|SGD|CHF)/gi;

export function detectExplicitCurrency(text: string): { symbol: string; code: string } | null {
  if (/\b(?:KES|KShs?\.?)\b/i.test(text) || /KShs?\.?\s*\d/i.test(text)) {
    return { symbol: 'KSh', code: 'KES' };
  }
  if (/₹|\bINR\b|\bRs\.?/i.test(text)) return { symbol: '₹', code: 'INR' };
  if (/€|\bEUR\b/i.test(text)) return { symbol: '€', code: 'EUR' };
  if (/£|\bGBP\b/i.test(text)) return { symbol: '£', code: 'GBP' };
  if (/¥|\bJPY\b/i.test(text)) return { symbol: '¥', code: 'JPY' };
  if (/\bAED\b/i.test(text)) return { symbol: 'AED', code: 'AED' };
  if (/\$|\bUSD\b/i.test(text)) return { symbol: '$', code: 'USD' };
  return null;
}

export function detectCurrencySymbol(text: string): { symbol: string; code: string } {
  return detectExplicitCurrency(text) ?? { symbol: '$', code: 'USD' };
}

export function parseFinancialNumber(raw: unknown): ParsedAmount {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { value: 0 };
    return { value: Math.round(raw * 100) / 100 };
  }

  if (raw === null || raw === undefined) {
    return { value: 0 };
  }

  let str = String(raw).trim();
  if (!str || /^[-–—]+$/.test(str) || /^(nil|null|n\/a|na|none)$/i.test(str)) {
    return { value: 0 };
  }

  let side: 'debit' | 'credit' | undefined;
  if (/\bdr\.?$/i.test(str) || /^dr\.?\s+/i.test(str)) {
    side = 'debit';
    str = str.replace(/\bdr\.?$/i, '').replace(/^dr\.?\s+/i, '').trim();
  } else if (/\bcr\.?$/i.test(str) || /^cr\.?\s+/i.test(str)) {
    side = 'credit';
    str = str.replace(/\bcr\.?$/i, '').replace(/^cr\.?\s+/i, '').trim();
  }

  const currencyMatch = str.match(CURRENCY_REGEX);
  const currencySymbol = currencyMatch ? currencyMatch[0] : undefined;
  str = str.replace(CURRENCY_REGEX, '').trim();

  let isNegative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    isNegative = true;
    str = str.slice(1, -1).trim();
  } else if (str.endsWith('-')) {
    isNegative = true;
    str = str.slice(0, -1).trim();
  } else if (str.startsWith('-')) {
    isNegative = true;
    str = str.slice(1).trim();
  }

  // Handle European format like "1.234.567,89" vs International/Indian "12,34,567.89"
  const lastComma = str.lastIndexOf(',');
  const lastDot = str.lastIndexOf('.');
  let cleaned = str.replace(/\s+/g, '');

  if (lastComma > lastDot && lastDot !== -1) {
    // Dots are thousands separators, comma is decimal
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (lastComma !== -1 && lastDot === -1) {
    // Check if single comma followed by exactly 2 digits and preceded by <=3 digits without other commas
    const commaCount = (cleaned.match(/,/g) || []).length;
    const afterComma = cleaned.slice(lastComma + 1);
    if (commaCount === 1 && afterComma.length <= 2 && cleaned.slice(0, lastComma).length <= 3) {
      // Could be decimal comma in European format, unless it's Indian/standard? Usually trial balances use . for decimal, but handle 12,50 carefully:
      // Wait: "1,00" is rare, "1,000" has 3 digits after comma. Only treat comma as decimal if exactly 2 digits AND total digits small.
      // Actually in Indian numbering "1,25,000" has 2 commas, "12,500" has 3 digits after comma.
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }

  // Strip any remaining non-numeric chars except dot
  cleaned = cleaned.replace(/[^0-9.]/g, '');

  if (!cleaned) {
    return { value: 0, side, currencySymbol };
  }

  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed)) {
    return { value: 0, side, currencySymbol };
  }

  const signed = isNegative ? -parsed : parsed;
  return {
    value: Math.round(signed * 100) / 100,
    side,
    currencySymbol,
  };
}

export function formatCurrency(
  amount: number | null | undefined,
  symbol = '$',
  options?: { compact?: boolean; decimals?: number; accountingNegative?: boolean }
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return 'N/A';
  }
  const decimals = options?.decimals ?? 0;
  const absVal = Math.abs(amount);
  const isNeg = amount < -0.005;

  const cleanSym = symbol.trim();
  const prefix = /[A-Za-z]$/.test(cleanSym) ? `${cleanSym} ` : cleanSym;

  if (options?.compact) {
    let formatted: string;
    if (absVal >= 1_000_000_000) {
      formatted = `${(absVal / 1_000_000_000).toFixed(2)}B`;
    } else if (absVal >= 1_000_000) {
      formatted = `${(absVal / 1_000_000).toFixed(2)}M`;
    } else if (absVal >= 1_000) {
      formatted = `${(absVal / 1_000).toFixed(1)}K`;
    } else {
      formatted = absVal.toFixed(decimals);
    }
    return isNeg ? `-${prefix}${formatted}` : `${prefix}${formatted}`;
  }

  const locale = cleanSym === '₹' || cleanSym === 'INR' || cleanSym === 'Rs.' ? 'en-IN' : 'en-US';
  const numStr = absVal.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  if (isNeg) {
    if (options?.accountingNegative) {
      return `(${prefix}${numStr})`;
    }
    return `-${prefix}${numStr}`;
  }
  return `${prefix}${numStr}`;
}

export function formatPct(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'N/A';
  }
  return `${value.toFixed(decimals)}%`;
}
