import type { TrialBalanceLine } from '../types/financial';
import { classifyAccountDeterministic } from './classifier';
import { detectCurrencySymbol, detectExplicitCurrency, parseFinancialNumber } from './numberParser';

export interface ParsedTrialBalanceResult {
  lines: TrialBalanceLine[];
  detectedCurrencySymbol: string;
  detectedCurrencyCode: string;
  hasExplicitCurrency: boolean;
  detectedCompanyName?: string;
  detectedPeriod?: string;
  warnings: string[];
}

const TOTAL_ROW_PATTERN = /^(total|grand\s+total|sub[\s-]?total|trial\s+balance\s+total|sum|balance\s+total)\b/i;

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function detectDelimiter(lines: string[]): string | 'whitespace' {
  const sample = lines.slice(0, 15);
  const counts = {
    '\t': 0,
    ',': 0,
    ';': 0,
    '|': 0,
  };

  for (const line of sample) {
    if (!line.trim()) continue;
    // Count outside quotes
    let inQuotes = false;
    for (const ch of line) {
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch in counts) {
        counts[ch as keyof typeof counts]++;
      }
    }
  }

  if (counts['\t'] >= sample.length * 0.5) return '\t';
  if (counts['|'] >= sample.length * 0.5) return '|';
  if (counts[';'] >= sample.length * 0.5 && counts[';'] > counts[',']) return ';';
  if (counts[','] >= sample.length * 0.5) return ',';
  return 'whitespace';
}

function tokenizeRow(line: string, delimiter: string | 'whitespace'): string[] {
  if (delimiter === 'whitespace') {
    return line
      .trim()
      .split(/\s{2,}/)
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
  }
  const cols = splitCsvLine(line, delimiter);
  if (delimiter === '|') {
    // Strip leading/trailing empty cells from markdown-style tables
    if (cols.length > 0 && cols[0] === '') cols.shift();
    if (cols.length > 0 && cols[cols.length - 1] === '') cols.pop();
  }
  return cols;
}

export function parseGridRows(
  rows: (string | number | null | undefined)[][],
  sourceText = ''
): ParsedTrialBalanceResult {
  const warnings: string[] = [];
  const currencySample = sourceText || rows.slice(0, 20).map((r) => r.join(' ')).join('\n');
  const explicitCurrency = detectExplicitCurrency(currencySample);
  const { symbol, code } = explicitCurrency ?? detectCurrencySymbol(currencySample);
  const hasExplicitCurrency = Boolean(explicitCurrency);

  let detectedCompanyName: string | undefined;
  let detectedPeriod: string | undefined;

  const cleanedRows = rows
    .map((r) => r.map((cell) => (cell === null || cell === undefined ? '' : String(cell).trim())))
    .filter((r) => r.some((c) => c.length > 0));

  if (cleanedRows.length === 0) {
    return {
      lines: [],
      detectedCurrencySymbol: symbol,
      detectedCurrencyCode: code,
      hasExplicitCurrency,
      warnings: ['No tabular data found in input.'],
    };
  }

  // Locate header row
  let headerIdx = -1;
  let colCode = -1;
  let colName = -1;
  let colDebit = -1;
  let colCredit = -1;
  let colAmount = -1;
  let colType = -1;
  let colPriorDebit = -1;
  let colPriorCredit = -1;

  for (let i = 0; i < Math.min(cleanedRows.length, 15); i++) {
    const row = cleanedRows[i];
    const joined = row.join(' ').toLowerCase();

    // Check metadata lines above header
    if (headerIdx === -1 && row.filter(Boolean).length <= 2) {
      const text = row.filter(Boolean).join(' ');
      if (/as\s+(at|of)|fy\s*\d|year\s+ended|period|march|december|\b20\d\d\b/i.test(text) && !detectedPeriod) {
        detectedPeriod = text;
      } else if (!/trial\s+balance/i.test(text) && text.length > 3 && text.length < 80 && !detectedCompanyName) {
        detectedCompanyName = text;
      }
    }

    const hasDr = /\b(debit|dr\.?)\b/i.test(joined);
    const hasCr = /\b(credit|cr\.?)\b/i.test(joined);
    const hasAccount = /\b(account|particulars|ledger|description|head|name)\b/i.test(joined);
    const hasAmount = /\b(amount|balance)\b/i.test(joined);

    if ((hasDr && hasCr) || (hasAccount && (hasDr || hasAmount))) {
      headerIdx = i;
      row.forEach((cell, idx) => {
        const lower = cell.toLowerCase();
        if (/\b(code|acct\s*no|a\/c\s*no|id|gl\s*code|number)\b/i.test(lower) && colCode === -1) {
          colCode = idx;
        } else if (/\b(account|particulars|ledger|description|head|name)\b/i.test(lower) && colName === -1) {
          colName = idx;
        } else if (/(prior|prev|opening|last|py|202\d).*(debit|dr)/i.test(lower)) {
          colPriorDebit = idx;
        } else if (/(prior|prev|opening|last|py|202\d).*(credit|cr)/i.test(lower)) {
          colPriorCredit = idx;
        } else if (/\b(debit|dr\.?)\b/i.test(lower)) {
          if (colDebit === -1) colDebit = idx;
          else if (colPriorDebit === -1) colPriorDebit = idx;
        } else if (/\b(credit|cr\.?)\b/i.test(lower)) {
          if (colCredit === -1) colCredit = idx;
          else if (colPriorCredit === -1) colPriorCredit = idx;
        } else if (/\b(amount|balance)\b/i.test(lower) && colAmount === -1) {
          colAmount = idx;
        } else if (/\b(dr\/cr|type|side|sign)\b/i.test(lower) && colType === -1) {
          colType = idx;
        }
      });
      break;
    }
  }

  const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
  const parsedLines: TrialBalanceLine[] = [];

  for (let i = startRow; i < cleanedRows.length; i++) {
    const row = cleanedRows[i];
    // Skip markdown separator rows like |---|---|
    if (row.every((c) => /^[-:=|\s]*$/.test(c))) continue;

    let accountCode = '';
    let accountName = '';
    let debit = 0;
    let credit = 0;
    let priorDebit: number | undefined;
    let priorCredit: number | undefined;

    if (headerIdx >= 0 && (colDebit >= 0 || colCredit >= 0 || colAmount >= 0)) {
      if (colCode >= 0) accountCode = row[colCode] ?? '';
      if (colName >= 0) {
        accountName = row[colName] ?? '';
      } else {
        // Pick first non-numeric cell not equal to colCode
        accountName =
          row.find(
            (c, idx) =>
              idx !== colCode &&
              idx !== colDebit &&
              idx !== colCredit &&
              idx !== colAmount &&
              c.length > 0 &&
              /[a-zA-Z]/.test(c)
          ) ?? '';
      }

      if (colDebit >= 0 || colCredit >= 0) {
        const drParsed = colDebit >= 0 ? parseFinancialNumber(row[colDebit]) : { value: 0 };
        const crParsed = colCredit >= 0 ? parseFinancialNumber(row[colCredit]) : { value: 0 };
        debit = Math.abs(drParsed.value);
        credit = Math.abs(crParsed.value);
        if (drParsed.value < 0 && credit === 0) {
          credit = Math.abs(drParsed.value);
          debit = 0;
        }
        if (crParsed.value < 0 && debit === 0) {
          debit = Math.abs(crParsed.value);
          credit = 0;
        }
      } else if (colAmount >= 0) {
        const amt = parseFinancialNumber(row[colAmount]);
        const sideHint = colType >= 0 ? (row[colType] ?? '').toLowerCase() : '';
        if (amt.side === 'credit' || /\bcr\b|credit/i.test(sideHint)) {
          credit = Math.abs(amt.value);
        } else if (amt.side === 'debit' || /\bdr\b|debit/i.test(sideHint)) {
          debit = Math.abs(amt.value);
        } else if (amt.value < 0) {
          credit = Math.abs(amt.value);
        } else {
          debit = amt.value;
        }
      }

      if (colPriorDebit >= 0 && row[colPriorDebit]) {
        priorDebit = Math.abs(parseFinancialNumber(row[colPriorDebit]).value);
      }
      if (colPriorCredit >= 0 && row[colPriorCredit]) {
        priorCredit = Math.abs(parseFinancialNumber(row[colPriorCredit]).value);
      }
    } else {
      // Heuristic columnless extraction (e.g., pasted plain text without header)
      const nonEmpty = row.filter((c) => c.length > 0);
      if (nonEmpty.length < 2) continue;

      // Identify numeric cells from the right
      const numericFlags = nonEmpty.map((c) => {
        const hasDigit = /\d/.test(c);
        const looksLikeCode = /^\d{3,6}$/.test(c) && nonEmpty.indexOf(c) === 0;
        return hasDigit && !looksLikeCode && !/[a-zA-Z]{4,}/.test(c.replace(/\b(dr|cr|usd|inr|eur|gbp|rs)\b/gi, ''));
      });

      const firstNumIdx = numericFlags.findIndex(Boolean);
      if (firstNumIdx <= 0) continue;

      const labelCells = nonEmpty.slice(0, firstNumIdx);
      const numCells = nonEmpty.slice(firstNumIdx);

      if (labelCells.length >= 2 && /^[A-Z0-9-]{2,10}$/i.test(labelCells[0])) {
        accountCode = labelCells[0];
        accountName = labelCells.slice(1).join(' ');
      } else {
        accountName = labelCells.join(' ');
      }

      if (numCells.length === 1) {
        const parsed = parseFinancialNumber(numCells[0]);
        if (parsed.side === 'credit' || parsed.value < 0) {
          credit = Math.abs(parsed.value);
        } else {
          debit = Math.abs(parsed.value);
        }
      } else {
        const p1 = parseFinancialNumber(numCells[0]);
        const p2 = parseFinancialNumber(numCells[1]);
        debit = Math.abs(p1.value);
        credit = Math.abs(p2.value);
        if (numCells.length >= 4) {
          priorDebit = Math.abs(parseFinancialNumber(numCells[2]).value);
          priorCredit = Math.abs(parseFinancialNumber(numCells[3]).value);
        }
      }
    }

    accountName = accountName.replace(/^["']|["']$/g, '').trim();
    if (!accountName || TOTAL_ROW_PATTERN.test(accountName)) {
      continue;
    }
    if (debit === 0 && credit === 0 && !priorDebit && !priorCredit) {
      continue;
    }

    const classification = classifyAccountDeterministic(accountName, debit, credit, accountCode);

    parsedLines.push({
      id: `tb-${i}-${Math.random().toString(36).slice(2, 7)}`,
      accountCode: accountCode || String(1000 + parsedLines.length * 10),
      accountName,
      debit,
      credit,
      priorDebit,
      priorCredit,
      category: classification.category,
      subType: classification.subType,
      costBehavior: classification.costBehavior,
      semiVariablePct: classification.semiVariablePct,
    });
  }

  if (parsedLines.length === 0) {
    warnings.push('Could not extract valid Debit/Credit lines. Try verifying headers or using AI extraction.');
  }

  return {
    lines: parsedLines,
    detectedCurrencySymbol: symbol,
    detectedCurrencyCode: code,
    hasExplicitCurrency,
    detectedCompanyName,
    detectedPeriod,
    warnings,
  };
}

export function parsePlainTextTrialBalance(rawText: string): ParsedTrialBalanceResult {
  const rawLines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (rawLines.length === 0) {
    return {
      lines: [],
      detectedCurrencySymbol: '$',
      detectedCurrencyCode: 'USD',
      hasExplicitCurrency: false,
      warnings: ['Input text is empty.'],
    };
  }

  const delimiter = detectDelimiter(rawLines);
  const grid = rawLines.map((line) => {
    const cols = tokenizeRow(line, delimiter);
    // If single-space separated line like "Cash 12,000 Dr", split smartly
    if (delimiter === 'whitespace' && cols.length === 1) {
      const m = line.trim().match(/^(\d{3,6}\s+)?(.+?)\s+([₹$€£(]?-?[\d,]+(?:\.\d+)?\)?(?:\s*(?:Dr|Cr)\.?)?)(?:\s+([₹$€£(]?-?[\d,]+(?:\.\d+)?\)?(?:\s*(?:Dr|Cr)\.?)?))?$/i);
      if (m) {
        return [m[1]?.trim() ?? '', m[2].trim(), m[3].trim(), m[4]?.trim() ?? ''].filter(Boolean);
      }
    }
    return cols;
  });

  return parseGridRows(grid, rawText);
}
