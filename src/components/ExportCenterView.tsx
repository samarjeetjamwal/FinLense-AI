import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Table2,
} from 'lucide-react';
import type {
  CompanyMetadata,
  ComputedFinancialPackage,
  ExecutiveCommentary,
  OpeningBalances,
  TrialBalanceLine,
  YearEndAdjustments,
} from '../types/financial';
import {
  exportExecutivePdfReport,
  exportFormulaExcelWorkbook,
  exportStatementCsv,
  exportWordReportPackage,
  type CsvStatementKey,
} from '../utils/exportEngine';

interface ExportCenterViewProps {
  metadata: CompanyMetadata;
  lines: TrialBalanceLine[];
  adjustments: YearEndAdjustments;
  openingBalances: OpeningBalances;
  pkg: ComputedFinancialPackage;
  commentary: ExecutiveCommentary | null;
}

const CSV_EXPORTS: Array<{ key: CsvStatementKey; label: string; detail: string }> = [
  { key: 'trial_balance', label: 'Staged Trial Balance', detail: 'Mapped accounts, IFRS heads & cost behavior' },
  { key: 'profit_loss', label: 'IFRS 18 Profit & Loss', detail: 'Operating, Investing, Financing & Tax categories' },
  { key: 'balance_sheet', label: 'Statement of Financial Position', detail: 'Assets, Equity & Liabilities with vertical %' },
  { key: 'cash_flow', label: 'IAS 7 Cash Flow Statement', detail: 'Operating (from Operating Profit), Investing, Financing' },
  { key: 'fund_flow', label: 'Fund Flow Working Capital', detail: 'Opening vs Closing working capital schedule' },
  { key: 'ratios', label: 'Financial Ratio Suite', detail: 'All 23 ratios with formulas, health & interpretations' },
  { key: 'common_size', label: 'Common-Size Analysis', detail: 'Vertical P&L and Balance Sheet percentages' },
];

export function ExportCenterView({
  metadata,
  lines,
  adjustments,
  openingBalances,
  pkg,
  commentary,
}: ExportCenterViewProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastExported, setLastExported] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const disabled = lines.length === 0;

  const runExport = async (key: string, label: string, fn: () => Promise<void> | void) => {
    setBusyKey(key);
    setExportError(null);
    try {
      await fn();
      setLastExported(`${label} downloaded successfully.`);
    } catch (err: unknown) {
      setExportError(err instanceof Error ? err.message : `Failed to export ${label}.`);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-[#0F172A] dark:text-white">
          Institutional Export Center
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Download board-ready IFRS 18 & IAS 7 financial packages in PDF, MS Word (.docx), formula-linked Excel (.xlsx), or individual CSV files
        </p>
      </div>

      {lastExported && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 px-4 py-3 flex items-center gap-2.5 text-xs font-medium text-[#10B981] dark:text-emerald-400"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{lastExported}</span>
        </div>
      )}

      {exportError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20 px-4 py-3 text-xs font-medium text-[#EF4444]"
        >
          {exportError}
        </div>
      )}

      {/* Three Executive Package Formats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. Executive PDF Report */}
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <FileText className="h-6 w-6 text-[#EF4444]" aria-hidden="true" />
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">.PDF</span>
            </div>
            <h3 className="mt-3 text-base font-semibold text-[#0F172A] dark:text-white">
              Executive PDF Report
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Board-ready formatted PDF containing IFRS 18 Profit & Loss, Statement of Financial Position, IAS 7 Cash Flow Statement, 23 Ratios, Marginal Costing, DuPont, Altman Z&apos;-Score, and AI CFO Commentary.
            </p>
          </div>
          <button
            type="button"
            disabled={disabled || busyKey !== null}
            onClick={() =>
              void runExport('pdf', 'Executive PDF Report', () =>
                exportExecutivePdfReport({ metadata, pkg, commentary })
              )
            }
            className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F172A] dark:bg-[#2563EB] hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            {busyKey === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download Executive PDF
          </button>
        </div>

        {/* 2. MS Word Report Package (.docx) */}
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <FileText className="h-6 w-6 text-[#2563EB]" aria-hidden="true" />
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">.DOCX</span>
            </div>
            <h3 className="mt-3 text-base font-semibold text-[#0F172A] dark:text-white">
              MS Word Report Package
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Fully editable Microsoft Word (.docx) document styled with institutional tables, tabular figures, IFRS 18 & IAS 7 disclosures, Fund Flow schedule, Ratio Suite, and CFO Commentary for audit packs.
            </p>
          </div>
          <button
            type="button"
            disabled={disabled || busyKey !== null}
            onClick={() =>
              void runExport('docx', 'MS Word Report Package (.docx)', () =>
                exportWordReportPackage({ metadata, pkg, commentary })
              )
            }
            className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            {busyKey === 'docx' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download Word (.docx)
          </button>
        </div>

        {/* 3. Formula-Driven Multi-Tab Excel Workbook */}
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <FileSpreadsheet className="h-6 w-6 text-[#10B981]" aria-hidden="true" />
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">.XLSX</span>
            </div>
            <h3 className="mt-3 text-base font-semibold text-[#0F172A] dark:text-white">
              Formula-Driven Excel Model
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              7-tab Excel workbook with live, working formulas (<span className="font-mono">SUM</span>, <span className="font-mono">SUMIFS</span>, <span className="font-mono">IFERROR</span>, cross-sheet links) connecting Trial Balance &amp; Adjustments directly to P&amp;L, Balance Sheet, Ratios, and CVP.
            </p>
          </div>
          <button
            type="button"
            disabled={disabled || busyKey !== null}
            onClick={() =>
              void runExport('xlsx', 'Formula-Driven Excel Workbook (.xlsx)', () =>
                exportFormulaExcelWorkbook({ metadata, lines, adjustments, openingBalances, pkg })
              )
            }
            className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-[#0F172A] dark:text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            {busyKey === 'xlsx' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download Formula Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* Individual Statement CSV Exports */}
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center gap-2">
          <Table2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
              Individual Statement CSV Exports
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Clean RFC-4180 CSV tables ready for BI tools, ERP import, or further scripting
            </p>
          </div>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
          {CSV_EXPORTS.map((item) => (
            <div
              key={item.key}
              className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
            >
              <div>
                <p className="text-sm font-medium text-[#0F172A] dark:text-slate-100">{item.label}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{item.detail}</p>
              </div>
              <button
                type="button"
                disabled={disabled || busyKey !== null}
                onClick={() =>
                  void runExport(`csv-${item.key}`, `${item.label} CSV`, () =>
                    exportStatementCsv(item.key, metadata, lines, pkg)
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-[#0F172A] dark:text-slate-200 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
