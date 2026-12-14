import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AccountCategory,
  AccountSubType,
  CompanyMetadata,
  CostBehavior,
  OpeningBalances,
  ReconciliationSummary,
  TrialBalanceLine,
  YearEndAdjustments,
} from '../types/financial';
import { ACCOUNT_CATEGORIES, COST_BEHAVIORS } from '../types/financial';
import { defaultCostBehaviorForCategory, defaultSubTypeForCategory } from '../engine/classifier';
import { deriveOpeningBalancesFromTB } from '../engine/financialEngine';
import { formatCurrency, SUPPORTED_CURRENCIES } from '../engine/numberParser';
import { MERIDIAN_SAMPLE, AETHERCLOUD_SAMPLE, type SampleDataset } from '../engine/sampleData';
import { readApiJson } from '../utils/apiClient';

interface UploadAndMapViewProps {
  lines: TrialBalanceLine[];
  reconciliation: ReconciliationSummary;
  adjustments: YearEndAdjustments;
  openingBalances: OpeningBalances;
  metadata: CompanyMetadata;
  onUpdateLines: (lines: TrialBalanceLine[]) => void;
  onUpdateAdjustments: (adj: YearEndAdjustments) => void;
  onUpdateOpeningBalances: (ob: OpeningBalances) => void;
  onUpdateMetadata: (meta: CompanyMetadata) => void;
  onLoadSample: (dataset: SampleDataset) => void;
  onProceedToStatements: () => void;
}

const SUB_TYPE_OPTIONS: Record<AccountCategory, Array<{ value: AccountSubType; label: string }>> = {
  Revenue: [
    { value: 'operating_revenue', label: 'Operating Revenue (IFRS 18)' },
    { value: 'other_income', label: 'Investing / Other Income (IFRS 18)' },
  ],
  'Direct Costs / COGS': [
    { value: 'opening_inventory', label: 'Opening Inventory' },
    { value: 'purchases', label: 'Purchases / Raw Materials' },
    { value: 'direct_expense', label: 'Direct Wages & Production Cost' },
  ],
  'Indirect Operating Expenses': [
    { value: 'operating_expense', label: 'Operating Expense (SG&A / R&D)' },
    { value: 'depreciation_amortization', label: 'Depreciation & Amortization' },
  ],
  'Finance Costs': [{ value: 'finance_cost', label: 'Interest & Borrowing Cost' }],
  'Non-Current Assets': [
    { value: 'fixed_asset_gross', label: 'PPE / Fixed Asset (Gross)' },
    { value: 'accumulated_depreciation', label: 'Accumulated Depreciation (Contra)' },
    { value: 'intangible_other_nca', label: 'Intangibles & Other NCA' },
  ],
  'Current Assets': [
    { value: 'cash_and_equivalents', label: 'Cash & Equivalents' },
    { value: 'trade_receivables', label: 'Trade Receivables' },
    { value: 'other_current_asset', label: 'Prepaid / Other Current Asset' },
    { value: 'suspense', label: 'Suspense Account' },
  ],
  Equity: [
    { value: 'share_capital', label: 'Share Capital' },
    { value: 'retained_earnings', label: 'Retained Earnings / Reserves' },
    { value: 'drawings_dividends', label: 'Dividends / Drawings (Debit)' },
  ],
  'Non-Current Liabilities': [
    { value: 'long_term_debt', label: 'Long-Term Debt / Leases' },
    { value: 'other_ncl', label: 'Other Non-Current Liability' },
  ],
  'Current Liabilities': [
    { value: 'trade_payables', label: 'Trade Payables' },
    { value: 'short_term_debt', label: 'Short-Term Debt / Overdraft' },
    { value: 'other_current_liability', label: 'Accrued / Tax / Other CL' },
  ],
};


export function UploadAndMapView({
  lines,
  reconciliation,
  adjustments,
  openingBalances,
  metadata,
  onUpdateLines,
  onUpdateAdjustments,
  onUpdateOpeningBalances,
  onUpdateMetadata,
  onLoadSample,
  onProceedToStatements,
}: UploadAndMapViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [rawText, setRawText] = useState('');
  const [preferAI, setPreferAI] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isClassifyingAI, setIsClassifyingAI] = useState(false);
  const [parseMessage, setParseMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [dragActive, setDragActive] = useState(false);

  const sym = metadata.currencySymbol;

  const filteredLines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lines.filter((line) => {
      if (categoryFilter !== 'ALL' && line.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        line.accountName.toLowerCase().includes(q) ||
        line.accountCode.toLowerCase().includes(q) ||
        line.category.toLowerCase().includes(q)
      );
    });
  }, [lines, searchQuery, categoryFilter]);

  const applyParsedPayload = (data: {
    lines: TrialBalanceLine[];
    detectedCurrencySymbol?: string;
    detectedCurrencyCode?: string;
    detectedCompanyName?: string;
    detectedPeriod?: string;
    parserMethod?: string;
    warnings?: string[];
  }) => {
    onUpdateLines(data.lines);
    onUpdateMetadata({
      ...metadata,
      companyName: data.detectedCompanyName || metadata.companyName,
      reportingPeriod: data.detectedPeriod || metadata.reportingPeriod,
      currencySymbol: data.detectedCurrencySymbol || metadata.currencySymbol,
      currencyCode: data.detectedCurrencyCode || metadata.currencyCode,
    });
    const derivedOB = deriveOpeningBalancesFromTB(data.lines);
    if (derivedOB) {
      onUpdateOpeningBalances(derivedOB);
    }
    const warnSuffix = data.warnings?.length ? ` (${data.warnings[0]})` : '';
    setParseMessage({
      type: 'success',
      text: `Extracted ${data.lines.length} accounts via ${data.parserMethod?.replace(/_/g, ' ') ?? 'parser'}.${warnSuffix}`,
    });
  };

  const handleFileUpload = async (file: File) => {
    setIsParsing(true);
    setParseMessage(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('preferAI', String(preferAI));

      const res = await fetch('/api/parse-trial-balance', {
        method: 'POST',
        body: formData,
      });
      const json = await readApiJson<Parameters<typeof applyParsedPayload>[0]>(
        res,
        'Unable to parse uploaded file.'
      );
      applyParsedPayload(json);
    } catch (err: unknown) {
      setParseMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'File upload failed.',
      });
    } finally {
      setIsParsing(false);
    }
  };

  const handleParsePastedText = async () => {
    if (!rawText.trim()) {
      setParseMessage({ type: 'error', text: 'Paste a CSV, tab-separated, or plain-text Trial Balance first.' });
      return;
    }
    setIsParsing(true);
    setParseMessage(null);
    try {
      const res = await fetch('/api/parse-trial-balance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText, preferAI }),
      });
      const json = await readApiJson<Parameters<typeof applyParsedPayload>[0]>(
        res,
        'Could not parse pasted text.'
      );
      applyParsedPayload(json);
    } catch (err: unknown) {
      setParseMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Parsing failed.',
      });
    } finally {
      setIsParsing(false);
    }
  };

  const handleAIClassify = async () => {
    if (lines.length === 0) return;
    setIsClassifyingAI(true);
    setParseMessage(null);
    try {
      const res = await fetch('/api/classify-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines }),
      });
      const json = await readApiJson<{ lines: TrialBalanceLine[] }>(
        res,
        'AI classification failed.'
      );
      onUpdateLines(json.lines);
      setParseMessage({
        type: 'success',
        text: `AI re-classified ${json.lines.length} accounts across IFRS 18 categories and cost behavior tags.`,
      });
    } catch (err: unknown) {
      setParseMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'AI classification failed.',
      });
    } finally {
      setIsClassifyingAI(false);
    }
  };

  const handleLineChange = (id: string, patch: Partial<TrialBalanceLine>) => {
    onUpdateLines(
      lines.map((line) => {
        if (line.id !== id) return line;
        const next = { ...line, ...patch };
        if (patch.category && patch.category !== line.category) {
          next.subType = defaultSubTypeForCategory(patch.category);
          next.costBehavior = defaultCostBehaviorForCategory(patch.category);
        }
        return next;
      })
    );
  };

  const handleAddRow = () => {
    const newRow: TrialBalanceLine = {
      id: `manual-${Date.now()}`,
      accountCode: String(9000 + lines.length * 10),
      accountName: 'New Ledger Account',
      debit: 0,
      credit: 0,
      category: 'Indirect Operating Expenses',
      subType: 'operating_expense',
      costBehavior: 'Fixed',
    };
    onUpdateLines([...lines, newRow]);
  };

  const handleDeleteRow = (id: string) => {
    onUpdateLines(lines.filter((l) => l.id !== id));
  };

  const handlePostToSuspense = () => {
    if (Math.abs(reconciliation.variance) < 0.01) return;
    const isDebitExcess = reconciliation.variance > 0;
    const absVar = Math.round(Math.abs(reconciliation.variance) * 100) / 100;

    const existingIdx = lines.findIndex((l) => l.subType === 'suspense');
    if (existingIdx >= 0) {
      const updated = [...lines];
      const cur = updated[existingIdx];
      const net = cur.debit - cur.credit - reconciliation.variance;
      updated[existingIdx] = {
        ...cur,
        debit: net > 0 ? Math.round(net * 100) / 100 : 0,
        credit: net < 0 ? Math.round(Math.abs(net) * 100) / 100 : 0,
      };
      onUpdateLines(updated);
      return;
    }

    const suspenseLine: TrialBalanceLine = {
      id: `suspense-${Date.now()}`,
      accountCode: '9999',
      accountName: 'Suspense Account (Reconciliation Plug)',
      debit: isDebitExcess ? 0 : absVar,
      credit: isDebitExcess ? absVar : 0,
      category: isDebitExcess ? 'Current Liabilities' : 'Current Assets',
      subType: 'suspense',
      costBehavior: 'N/A',
    };
    onUpdateLines([...lines, suspenseLine]);
  };

  const handleAutoDeriveOpening = () => {
    const derived = deriveOpeningBalancesFromTB(lines);
    if (derived) {
      onUpdateOpeningBalances(derived);
      setParseMessage({
        type: 'success',
        text: 'Populated Opening Balances from comparative prior-period columns in the Trial Balance.',
      });
    } else {
      setParseMessage({
        type: 'error',
        text: 'No comparative prior-period columns detected in current Trial Balance. Enter Opening Balances manually below.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Row 1: Ingestion Panel + Entity Setup */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Universal Multi-Format Ingestion Card */}
        <div className="xl:col-span-7 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-white">
                Universal Trial Balance Ingestion
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                PDF (digital or scanned), Excel (.xlsx/.xls), CSV, Word (.docx/.doc), PNG/JPG, or pasted text
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setInputMode('file')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inputMode === 'file'
                    ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                File Upload
              </button>
              <button
                type="button"
                onClick={() => setInputMode('paste')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inputMode === 'paste'
                    ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Paste Raw Text
              </button>
            </div>
          </div>

          {inputMode === 'file' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleFileUpload(dropped);
              }}
              className={`flex-1 flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
                dragActive
                  ? 'border-[#2563EB] bg-blue-50/50 dark:bg-blue-950/20'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.xlsx,.xls,.csv,.tsv,.txt,.docx,.doc,.png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileUpload(f);
                  e.target.value = '';
                }}
              />
              {isParsing ? (
                <div className="flex flex-col items-center gap-2 py-3">
                  <Loader2 className="h-7 w-7 animate-spin text-[#2563EB]" />
                  <p className="text-sm font-medium text-[#0F172A] dark:text-slate-100">
                    Extracting accounts & running reconciliation check...
                  </p>
                </div>
              ) : (
                <>
                  <FileUp className="h-7 w-7 text-slate-400 dark:text-slate-500 mb-2" aria-hidden="true" />
                  <p className="text-sm font-medium text-[#0F172A] dark:text-slate-100">
                    Drop a Trial Balance file here or browse your device
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Deterministic parsing for Excel/CSV/DOCX · Gemini Vision OCR for scanned PDFs & photos
                  </p>
                  <div className="mt-4 w-full flex flex-col sm:flex-row sm:flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full sm:w-auto px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      Select Trial Balance File
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadSample(MERIDIAN_SAMPLE)}
                      className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-[#0F172A] dark:text-slate-200 transition-colors whitespace-nowrap"
                    >
                      Load Manufacturing Sample
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadSample(AETHERCLOUD_SAMPLE)}
                      className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-[#0F172A] dark:text-slate-200 transition-colors whitespace-nowrap"
                    >
                      Load SaaS Sample
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col gap-3">
              <label htmlFor="raw-tb-textarea" className="sr-only">
                Paste Trial Balance text or CSV
              </label>
              <textarea
                id="raw-tb-textarea"
                rows={6}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={`Code, Account Name, Debit, Credit\n1010, Cash & Bank, 250000, 0\n4010, Product Sales, 0, 620000\n5020, Raw Materials, 370000, 0`}
                className="w-full flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2.5 text-xs font-mono text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setRawText(
                      `Code,Account Name,Debit,Credit\n1010,Cash & Bank Balances,245000,0\n1020,Accounts Receivable,165000,0\n1510,Machinery & Equipment,540000,0\n1590,Accumulated Depreciation,0,90000\n2010,Trade Payables,0,115000\n2510,Bank Term Loan,0,220000\n3010,Share Capital,0,300000\n3020,Retained Earnings,0,85000\n4010,Operating Sales Revenue,0,980000\n5020,Cost of Direct Materials,460000,0\n6110,Staff Salaries,210000,0\n6120,Facility Rent & Admin,115000,0\n6210,Depreciation Expense,35000,0\n8010,Loan Interest Expense,20000,0`
                    )
                  }
                  className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap"
                >
                  Insert Example CSV
                </button>
                <button
                  type="button"
                  disabled={isParsing}
                  onClick={() => void handleParsePastedText()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  {isParsing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardPaste className="h-3.5 w-3.5" />}
                  Parse & Stage Trial Balance
                </button>
              </div>
            </div>
          )}

          {/* Parser options + Feedback */}
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={preferAI}
                onChange={(e) => setPreferAI(e.target.checked)}
                className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
              />
              Use Gemini AI extraction for unstructured layouts
            </label>

            {parseMessage && (
              <p
                role="status"
                className={`text-xs font-medium ${
                  parseMessage.type === 'error'
                    ? 'text-[#EF4444] dark:text-rose-400'
                    : 'text-[#10B981] dark:text-emerald-400'
                }`}
              >
                {parseMessage.text}
              </p>
            )}
          </div>
        </div>

        {/* Entity & Reporting Period Settings */}
        <div className="xl:col-span-5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-white">
              Entity & Reporting Parameters
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Applied across IFRS 18 statements, ratios, CVP model, and exported reports
            </p>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label htmlFor="company-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Company Name
                </label>
                <input
                  id="company-name"
                  type="text"
                  value={metadata.companyName}
                  onChange={(e) => onUpdateMetadata({ ...metadata, companyName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reporting-period" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Reporting Period
                </label>
                <input
                  id="reporting-period"
                  type="text"
                  value={metadata.reportingPeriod}
                  onChange={(e) => onUpdateMetadata({ ...metadata, reportingPeriod: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="currency-select" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Reporting Currency
                </label>
                <select
                  id="currency-select"
                  value={metadata.currencyCode}
                  onChange={(e) => {
                    const found = SUPPORTED_CURRENCIES.find((c) => c.code === e.target.value);
                    if (found) {
                      onUpdateMetadata({
                        ...metadata,
                        currencyCode: found.code,
                        currencySymbol: found.symbol,
                      });
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="unit-price" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Avg. Selling Price / Unit (CVP)
                </label>
                <input
                  id="unit-price"
                  type="number"
                  min={0}
                  step="any"
                  value={metadata.unitPrice}
                  onChange={(e) => onUpdateMetadata({ ...metadata, unitPrice: Number(e.target.value) || 0 })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="target-profit" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Target Profit ({sym})
                </label>
                <input
                  id="target-profit"
                  type="number"
                  min={0}
                  step="any"
                  value={metadata.targetProfit}
                  onChange={(e) => onUpdateMetadata({ ...metadata, targetProfit: Number(e.target.value) || 0 })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              IFRS 18 & IAS 7 engine recalculates live
            </span>
            <button
              type="button"
              onClick={onProceedToStatements}
              disabled={lines.length === 0}
              className="px-4 py-2 rounded-lg bg-[#0F172A] dark:bg-[#2563EB] hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              View Financial Statements
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Live Auto-Balancing Reconciliation Bar */}
      <div
        className={`rounded-xl border px-5 py-4 flex flex-wrap items-center justify-between gap-4 ${
          reconciliation.lineCount === 0
            ? 'border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A]'
            : reconciliation.isBalanced
              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20'
              : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20'
        }`}
      >
        <div className="flex items-center gap-3">
          {reconciliation.isBalanced ? (
            <CheckCircle2 className="h-5 w-5 text-[#10B981] shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle
              className={`h-5 w-5 shrink-0 ${reconciliation.lineCount === 0 ? 'text-slate-400' : 'text-[#EF4444]'}`}
              aria-hidden="true"
            />
          )}
          <div>
            <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
              {reconciliation.lineCount === 0
                ? 'Awaiting Trial Balance Data'
                : reconciliation.isBalanced
                  ? 'Trial Balance Reconciled — Total Debits Equal Total Credits'
                  : `Trial Balance Out of Balance by ${formatCurrency(Math.abs(reconciliation.variance), sym)}`}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 fin-num">
              Debits: {formatCurrency(reconciliation.totalDebits, sym)} · Credits: {formatCurrency(reconciliation.totalCredits, sym)} · Variance: {formatCurrency(reconciliation.variance, sym)} · {reconciliation.lineCount} accounts
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!reconciliation.isBalanced && reconciliation.lineCount > 0 && (
            <button
              type="button"
              onClick={handlePostToSuspense}
              className="px-3.5 py-2 rounded-lg bg-[#EF4444] hover:bg-rose-600 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Post Variance to Suspense
            </button>
          )}
          <button
            type="button"
            disabled={isClassifyingAI || lines.length === 0}
            onClick={() => void handleAIClassify()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-[#0F172A] dark:text-slate-200 transition-colors whitespace-nowrap"
          >
            {isClassifyingAI ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />}
            AI Re-Classify Accounts
          </button>
          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-[#0F172A] dark:text-slate-200 transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Account
          </button>
        </div>
      </div>

      {/* Row 3: Editable Trial Balance Staging & Classification Table */}
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-white">
              Trial Balance Staging & IFRS 18 Account Mapping
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Edit amounts inline or override IFRS 18 categories and Fixed/Variable cost tags — statements recalculate instantly
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter accounts..."
                aria-label="Filter trial balance accounts"
                className="pl-8 pr-3 py-1.5 w-48 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
            </div>
            <select
              aria-label="Filter by accounting head"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
            >
              <option value="ALL">All Categories ({lines.length})</option>
              {ACCOUNT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-3 w-24">Code</th>
                <th className="py-2.5 px-3 min-w-[200px]">Account Name</th>
                <th className="py-2.5 px-3 text-right w-32">Debit ({sym})</th>
                <th className="py-2.5 px-3 text-right w-32">Credit ({sym})</th>
                <th className="py-2.5 px-3 min-w-[195px]">IFRS 18 Category</th>
                <th className="py-2.5 px-3 min-w-[185px]">Line Sub-Type</th>
                <th className="py-2.5 px-3 min-w-[135px]">Cost Behavior</th>
                <th className="py-2.5 px-3 w-12 text-center">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filteredLines.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    No trial balance rows match your current filter. Upload a file or load a sample dataset above.
                  </td>
                </tr>
              ) : (
                filteredLines.map((line) => {
                  const subOpts = SUB_TYPE_OPTIONS[line.category] ?? [];
                  return (
                    <tr
                      key={line.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          aria-label={`Code for ${line.accountName}`}
                          value={line.accountCode}
                          onChange={(e) => handleLineChange(line.id, { accountCode: e.target.value })}
                          className="w-full rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-[#2563EB] bg-transparent px-1.5 py-1 fin-num text-slate-700 dark:text-slate-300 focus:outline-none"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          aria-label={`Account name ${line.accountCode}`}
                          value={line.accountName}
                          onChange={(e) => handleLineChange(line.id, { accountName: e.target.value })}
                          className="w-full rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-[#2563EB] bg-transparent px-1.5 py-1 font-medium text-[#0F172A] dark:text-slate-100 focus:outline-none"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          aria-label={`Debit for ${line.accountName}`}
                          value={line.debit}
                          onChange={(e) =>
                            handleLineChange(line.id, { debit: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full text-right rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-[#2563EB] bg-transparent px-1.5 py-1 fin-num text-[#0F172A] dark:text-slate-100 focus:outline-none"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          aria-label={`Credit for ${line.accountName}`}
                          value={line.credit}
                          onChange={(e) =>
                            handleLineChange(line.id, { credit: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full text-right rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-[#2563EB] bg-transparent px-1.5 py-1 fin-num text-[#0F172A] dark:text-slate-100 focus:outline-none"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <select
                          aria-label={`Category for ${line.accountName}`}
                          value={line.category}
                          onChange={(e) =>
                            handleLineChange(line.id, { category: e.target.value as AccountCategory })
                          }
                          className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                        >
                          {ACCOUNT_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1.5 px-2">
                        <select
                          aria-label={`Sub-type for ${line.accountName}`}
                          value={line.subType}
                          onChange={(e) =>
                            handleLineChange(line.id, { subType: e.target.value as AccountSubType })
                          }
                          className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-700 dark:text-slate-300 focus:border-[#2563EB] focus:outline-none"
                        >
                          {subOpts.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1.5 px-2">
                        <div className="flex items-center gap-1">
                          <select
                            aria-label={`Cost behavior for ${line.accountName}`}
                            value={line.costBehavior}
                            onChange={(e) =>
                              handleLineChange(line.id, {
                                costBehavior: e.target.value as CostBehavior,
                                semiVariablePct:
                                  e.target.value === 'Semi-Variable'
                                    ? (line.semiVariablePct ?? 50)
                                    : undefined,
                              })
                            }
                            className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-700 dark:text-slate-300 focus:border-[#2563EB] focus:outline-none"
                          >
                            {COST_BEHAVIORS.map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                          {line.costBehavior === 'Semi-Variable' && (
                            <input
                              type="number"
                              min={0}
                              max={100}
                              title="Variable % split"
                              aria-label={`Variable percentage split for ${line.accountName}`}
                              value={line.semiVariablePct ?? 50}
                              onChange={(e) =>
                                handleLineChange(line.id, {
                                  semiVariablePct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                })
                              }
                              className="w-12 text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1 py-1 fin-num text-xs text-slate-700 dark:text-slate-300"
                            />
                          )}
                        </div>
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(line.id)}
                          aria-label={`Delete account ${line.accountName}`}
                          className="p-1 rounded text-slate-400 hover:text-[#EF4444] hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/80 text-xs font-bold">
                <td colSpan={2} className="py-2.5 px-3 text-[#0F172A] dark:text-white">
                  Trial Balance Totals
                </td>
                <td className="py-2.5 px-3 text-right fin-num text-[#0F172A] dark:text-white">
                  {formatCurrency(reconciliation.totalDebits, sym)}
                </td>
                <td className="py-2.5 px-3 text-right fin-num text-[#0F172A] dark:text-white">
                  {formatCurrency(reconciliation.totalCredits, sym)}
                </td>
                <td colSpan={4} className="py-2.5 px-3 fin-num">
                  <span
                    className={
                      reconciliation.isBalanced
                        ? 'text-[#10B981]'
                        : 'text-[#EF4444]'
                    }
                  >
                    Variance: {formatCurrency(reconciliation.variance, sym)}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Row 4: Year-End Adjustments + Optional Opening Balances */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Year-End Adjustments */}
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-white">
              Year-End Adjustments
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Applied symmetrically to both IFRS 18 Profit & Loss and Balance Sheet to preserve double-entry balance
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="adj-closing-inv" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Closing Inventory / Stock ({sym})
              </label>
              <input
                id="adj-closing-inv"
                type="number"
                min={0}
                step="any"
                value={adjustments.closingInventory}
                onChange={(e) =>
                  onUpdateAdjustments({ ...adjustments, closingInventory: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="adj-dep" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {adjustments.useDepreciationRate ? 'Depreciation Rate (% PPE)' : `Additional Depreciation (${sym})`}
                </label>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateAdjustments({
                      ...adjustments,
                      useDepreciationRate: !adjustments.useDepreciationRate,
                    })
                  }
                  className="text-[11px] font-medium text-[#2563EB] hover:underline"
                >
                  Use {adjustments.useDepreciationRate ? 'Fixed Amount' : '% Rate'}
                </button>
              </div>
              <input
                id="adj-dep"
                type="number"
                min={0}
                step="any"
                value={
                  adjustments.useDepreciationRate
                    ? adjustments.depreciationRatePct
                    : adjustments.additionalDepreciation
                }
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  if (adjustments.useDepreciationRate) {
                    onUpdateAdjustments({ ...adjustments, depreciationRatePct: val });
                  } else {
                    onUpdateAdjustments({ ...adjustments, additionalDepreciation: val });
                  }
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="adj-accrued" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Accrued Expenses ({sym})
              </label>
              <input
                id="adj-accrued"
                type="number"
                min={0}
                step="any"
                value={adjustments.accruedExpenses}
                onChange={(e) =>
                  onUpdateAdjustments({ ...adjustments, accruedExpenses: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="adj-prepaid" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Prepaid Expenses ({sym})
              </label>
              <input
                id="adj-prepaid"
                type="number"
                min={0}
                step="any"
                value={adjustments.prepaidExpenses}
                onChange={(e) =>
                  onUpdateAdjustments({ ...adjustments, prepaidExpenses: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="adj-unearned" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Unearned / Deferred Revenue ({sym})
              </label>
              <input
                id="adj-unearned"
                type="number"
                min={0}
                step="any"
                value={adjustments.unearnedRevenue}
                onChange={(e) =>
                  onUpdateAdjustments({ ...adjustments, unearnedRevenue: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="adj-bad-debt" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Bad Debt / Loss Allowance ({sym})
              </label>
              <input
                id="adj-bad-debt"
                type="number"
                min={0}
                step="any"
                value={adjustments.badDebtProvision}
                onChange={(e) =>
                  onUpdateAdjustments({ ...adjustments, badDebtProvision: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="adj-tax-rate" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Corporate Tax Rate (%)
              </label>
              <input
                id="adj-tax-rate"
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={adjustments.corporateTaxRatePct}
                onChange={(e) =>
                  onUpdateAdjustments({
                    ...adjustments,
                    corporateTaxRatePct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="adj-principal" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Annual Debt Principal Repayment ({sym})
              </label>
              <input
                id="adj-principal"
                type="number"
                min={0}
                step="any"
                value={adjustments.annualPrincipalRepayment}
                onChange={(e) =>
                  onUpdateAdjustments({
                    ...adjustments,
                    annualPrincipalRepayment: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Optional Opening Balances / Prior-Period Figures */}
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-white">
                Opening Balances (Prior Period)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Unlocks exact multi-period IAS 7 Cash Flow reconciliation and Fund Flow Working Capital schedule
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAutoDeriveOpening}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3" />
                Derive from TB
              </button>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F172A] dark:text-slate-200 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={openingBalances.enabled}
                  onChange={(e) =>
                    onUpdateOpeningBalances({ ...openingBalances, enabled: e.target.checked })
                  }
                  className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
                Enable
              </label>
            </div>
          </div>

          {!openingBalances.enabled ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center">
              <p className="text-sm font-medium text-[#0F172A] dark:text-slate-200">
                Single-Period Cash Bridge Active
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                Enable Opening Balances to compute exact comparative working capital movements, net capital expenditure, and full IAS 7 Cash Flow reconciliation.
              </p>
              <button
                type="button"
                onClick={() => onUpdateOpeningBalances({ ...openingBalances, enabled: true })}
                className="mt-3 px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-[#0F172A] dark:text-slate-200"
              >
                Enter Opening Balances
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {(
                [
                  ['cashAndEquivalents', 'Opening Cash'],
                  ['tradeReceivables', 'Opening Receivables'],
                  ['inventory', 'Opening Inventory'],
                  ['otherCurrentAssets', 'Other Current Assets'],
                  ['netNonCurrentAssets', 'Net Non-Current Assets'],
                  ['tradePayables', 'Opening Payables'],
                  ['shortTermDebt', 'Short-Term Debt'],
                  ['otherCurrentLiabilities', 'Other Current Liab.'],
                  ['nonCurrentLiabilities', 'Non-Current Liab.'],
                  ['shareCapital', 'Opening Share Capital'],
                  ['retainedEarnings', 'Opening Retained Earn.'],
                ] as Array<[keyof OpeningBalances, string]>
              ).map(([field, label]) => (
                <div key={field}>
                  <label htmlFor={`ob-${field}`} className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1 truncate">
                    {label}
                  </label>
                  <input
                    id={`ob-${field}`}
                    type="number"
                    step="any"
                    value={Number(openingBalances[field]) || 0}
                    onChange={(e) =>
                      onUpdateOpeningBalances({
                        ...openingBalances,
                        [field]: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs fin-num text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
