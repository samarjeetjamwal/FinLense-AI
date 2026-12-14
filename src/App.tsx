/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Menu,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CompanyMetadata,
  DataSource,
  ExecutiveCommentary,
  IngestedTrialBalancePayload,
  OpeningBalances,
  TrialBalanceLine,
  YearEndAdjustments,
} from './types/financial';
import { computeFinancialPackage, deriveOpeningBalancesFromTB } from './engine/financialEngine';
import { formatCurrency, SUPPORTED_CURRENCIES } from './engine/numberParser';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_OPENING_BALANCES,
  MERIDIAN_SAMPLE,
  type SampleDataset,
} from './engine/sampleData';
import { Sidebar, type NavSectionId } from './components/Sidebar';
import { KpiStrip } from './components/KpiStrip';
import { UploadAndMapView } from './components/UploadAndMapView';
import { FinancialStatementsView } from './components/FinancialStatementsView';
import { RatioAnalysisView } from './components/RatioAnalysisView';
import { MarginalCostingView } from './components/MarginalCostingView';
import { AnalystInsightsView } from './components/AnalystInsightsView';
import { ExportCenterView } from './components/ExportCenterView';

const STORAGE_KEY = 'finlens_ai_workspace_v1';
const THEME_KEY = 'finlens_ai_theme_v1';

interface PersistedWorkspace {
  lines: TrialBalanceLine[];
  adjustments: YearEndAdjustments;
  openingBalances: OpeningBalances;
  metadata: CompanyMetadata;
  dataSource: DataSource;
  sourceLabel: string;
  reportsExecuted: boolean;
  lastExecutedAt: string | null;
}

function createBlankMetadata(currencyCode = 'USD', currencySymbol = '$'): CompanyMetadata {
  return {
    companyName: '',
    reportingPeriod: 'FY 2025–26',
    currencySymbol,
    currencyCode,
    unitPrice: 0,
    targetProfit: 0,
  };
}

function deriveEntityNameFromFilename(fileName?: string): string {
  if (!fileName) return 'Uploaded Entity';
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base || /^pasted\s+trial\s+balance$/i.test(base)) {
    return 'Uploaded Entity';
  }
  const stripped = base.replace(/\b(trial\s*balance|tb|ledger|export|final|fy\s*\d{2,4})\b/gi, '').replace(/\s+/g, ' ').trim();
  const chosen = stripped.length >= 2 ? stripped : base;
  return chosen
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

function loadInitialWorkspace(): PersistedWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;

      // Honor explicit blank state across reloads (never resurrect sample data)
      if (parsed.dataSource === 'blank') {
        return {
          lines: [],
          adjustments: parsed.adjustments ?? { ...DEFAULT_ADJUSTMENTS },
          openingBalances: parsed.openingBalances ?? { ...DEFAULT_OPENING_BALANCES },
          metadata: parsed.metadata ?? createBlankMetadata(),
          dataSource: 'blank',
          sourceLabel: '',
          reportsExecuted: false,
          lastExecutedAt: null,
        };
      }

      if (
        Array.isArray(parsed.lines) &&
        parsed.lines.length > 0 &&
        parsed.adjustments &&
        parsed.openingBalances &&
        parsed.metadata
      ) {
        return {
          lines: parsed.lines,
          adjustments: parsed.adjustments,
          openingBalances: parsed.openingBalances,
          metadata: parsed.metadata,
          dataSource: parsed.dataSource ?? 'sample',
          sourceLabel: parsed.sourceLabel ?? (parsed.metadata.companyName || 'Saved Workspace'),
          reportsExecuted: typeof parsed.reportsExecuted === 'boolean' ? parsed.reportsExecuted : true,
          lastExecutedAt: parsed.lastExecutedAt ?? null,
        };
      }
    }
  } catch {
    // Fall back to default institutional sample on first visit
  }
  return {
    lines: MERIDIAN_SAMPLE.lines,
    adjustments: MERIDIAN_SAMPLE.adjustments,
    openingBalances: MERIDIAN_SAMPLE.openingBalances,
    metadata: MERIDIAN_SAMPLE.metadata,
    dataSource: 'sample',
    sourceLabel: `${MERIDIAN_SAMPLE.label} (Sample)`,
    reportsExecuted: true,
    lastExecutedAt: null,
  };
}

const SECTION_LABELS: Record<NavSectionId, string> = {
  upload: 'Upload & Map',
  statements: 'Financial Statements',
  ratios: 'Ratio Analysis',
  marginal: 'Marginal Costing',
  insights: 'Analyst Insights',
  export: 'Export Center',
};

export default function App() {
  const initial = useMemo(() => loadInitialWorkspace(), []);

  const [activeSection, setActiveSection] = useState<NavSectionId>('upload');
  const [lines, setLines] = useState<TrialBalanceLine[]>(initial.lines);
  const [adjustments, setAdjustments] = useState<YearEndAdjustments>(initial.adjustments);
  const [openingBalances, setOpeningBalances] = useState<OpeningBalances>(initial.openingBalances);
  const [metadata, setMetadata] = useState<CompanyMetadata>(initial.metadata);
  const [dataSource, setDataSource] = useState<DataSource>(initial.dataSource);
  const [sourceLabel, setSourceLabel] = useState<string>(initial.sourceLabel);
  const [reportsExecuted, setReportsExecuted] = useState<boolean>(initial.reportsExecuted);
  const [lastExecutedAt, setLastExecutedAt] = useState<string | null>(initial.lastExecutedAt);
  const [clearedBackup, setClearedBackup] = useState<PersistedWorkspace | null>(null);
  const [commentary, setCommentary] = useState<ExecutiveCommentary | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage quota errors
    }
  }, [isDark]);

  // Autosave active workspace to localStorage (including explicit blank state)
  useEffect(() => {
    try {
      const payload: PersistedWorkspace = {
        lines,
        adjustments,
        openingBalances,
        metadata,
        dataSource,
        sourceLabel,
        reportsExecuted,
        lastExecutedAt,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [lines, adjustments, openingBalances, metadata, dataSource, sourceLabel, reportsExecuted, lastExecutedAt]);

  // Memoized real-time financial computation engine (zero lag on edits & sliders)
  const financialPackage = useMemo(
    () => computeFinancialPackage(lines, adjustments, openingBalances, metadata),
    [lines, adjustments, openingBalances, metadata]
  );

  // Atomically ingest a newly uploaded or pasted Trial Balance — completely replaces old sample data
  const handleIngestTrialBalance = (payload: IngestedTrialBalancePayload) => {
    setLines(payload.lines);
    setAdjustments({ ...DEFAULT_ADJUSTMENTS });
    const derivedOB = deriveOpeningBalancesFromTB(payload.lines);
    setOpeningBalances(derivedOB ?? { ...DEFAULT_OPENING_BALANCES });
    setMetadata((prev) => {
      const shouldUpdateCurrency = Boolean(
        payload.hasExplicitCurrency &&
          payload.detectedCurrencyCode &&
          payload.detectedCurrencySymbol
      );
      return {
        companyName:
          payload.detectedCompanyName?.trim() ||
          deriveEntityNameFromFilename(payload.sourceFileName),
        reportingPeriod: payload.detectedPeriod?.trim() || 'FY 2025–26',
        currencySymbol: shouldUpdateCurrency
          ? payload.detectedCurrencySymbol!
          : prev.currencySymbol,
        currencyCode: shouldUpdateCurrency
          ? payload.detectedCurrencyCode!
          : prev.currencyCode,
        unitPrice: 0,
        targetProfit: 0,
      };
    });
    setCommentary(null);
    setDataSource('uploaded');
    setSourceLabel(payload.sourceLabel);
    setReportsExecuted(false);
    setLastExecutedAt(null);
    setClearedBackup(null);
  };

  // Clear all old data cleanly and keep workspace blank (with one-click Undo recovery)
  const handleClearAllData = () => {
    if (lines.length > 0) {
      setClearedBackup({
        lines,
        adjustments,
        openingBalances,
        metadata,
        dataSource,
        sourceLabel,
        reportsExecuted,
        lastExecutedAt,
      });
    }
    setLines([]);
    setAdjustments({ ...DEFAULT_ADJUSTMENTS });
    setOpeningBalances({ ...DEFAULT_OPENING_BALANCES });
    setMetadata((prev) => createBlankMetadata(prev.currencyCode, prev.currencySymbol));
    setCommentary(null);
    setDataSource('blank');
    setSourceLabel('');
    setReportsExecuted(false);
    setLastExecutedAt(null);
    setActiveSection('upload');
  };

  const handleUndoClear = () => {
    if (!clearedBackup) return;
    setLines(clearedBackup.lines);
    setAdjustments(clearedBackup.adjustments);
    setOpeningBalances(clearedBackup.openingBalances);
    setMetadata(clearedBackup.metadata);
    setDataSource(clearedBackup.dataSource);
    setSourceLabel(clearedBackup.sourceLabel);
    setReportsExecuted(clearedBackup.reportsExecuted);
    setLastExecutedAt(clearedBackup.lastExecutedAt);
    setClearedBackup(null);
  };

  const handleLoadSample = (dataset: SampleDataset) => {
    setLines(dataset.lines);
    setAdjustments(dataset.adjustments);
    setOpeningBalances(dataset.openingBalances);
    setMetadata(dataset.metadata);
    setCommentary(null);
    setDataSource('sample');
    setSourceLabel(`${dataset.label} (Sample)`);
    setReportsExecuted(true);
    setLastExecutedAt(null);
    setClearedBackup(null);
  };

  const handleUpdateLines = (next: TrialBalanceLine[]) => {
    setLines(next);
    setCommentary(null);
    if (next.length === 0) {
      setDataSource('blank');
      setReportsExecuted(false);
      setLastExecutedAt(null);
    } else if (dataSource === 'blank') {
      setDataSource('manual');
      setSourceLabel('Manual Ledger Entry');
      setReportsExecuted(false);
      setClearedBackup(null);
    }
  };

  // Explicit Execute & Generate All Reports trigger
  const handleExecuteReports = () => {
    if (lines.length === 0) return;
    const stamp = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setReportsExecuted(true);
    setLastExecutedAt(stamp);
    setActiveSection('statements');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const sym = metadata.currencySymbol;
  const displayEntityName =
    metadata.companyName.trim() ||
    (lines.length === 0 ? 'Empty Workspace' : 'Untitled Entity');

  const isReportSection = activeSection !== 'upload';
  const showEmptyReportState = isReportSection && lines.length === 0;
  const showPendingExecutionState = isReportSection && lines.length > 0 && !reportsExecuted;

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC] transition-colors">
      {/* Left Midnight Navy Sidebar */}
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        reconciliation={financialPackage.reconciliation}
        dataSource={dataSource}
        reportsExecuted={reportsExecuted}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
        onLoadSample={handleLoadSample}
        onClearData={handleClearAllData}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Contextual Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#E2E8F0] dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xs">
          <div className="px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden rounded-lg p-2 -ml-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="font-semibold text-[#0F172A] dark:text-white truncate">
                  {displayEntityName}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 hidden sm:inline">
                  /
                </span>
                <span className="text-slate-500 dark:text-slate-400 truncate hidden sm:inline">
                  {SECTION_LABELS[activeSection]}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden xl:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                IFRS 18 · IAS 7
              </span>
              <select
                aria-label="Select reporting currency"
                value={metadata.currencyCode}
                onChange={(e) => {
                  const found = SUPPORTED_CURRENCIES.find((c) => c.code === e.target.value);
                  if (found) {
                    setMetadata((prev) => ({
                      ...prev,
                      currencyCode: found.code,
                      currencySymbol: found.symbol,
                    }));
                    setCommentary(null);
                  }
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none cursor-pointer"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.shortLabel}
                  </option>
                ))}
              </select>

              {lines.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllData}
                  title="Remove current trial balance, adjustments, and opening balances"
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-[#EF4444] text-slate-600 dark:text-slate-300 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Clear Data</span>
                </button>
              )}

              {lines.length > 0 && !reportsExecuted ? (
                <button
                  type="button"
                  onClick={handleExecuteReports}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#10B981] hover:bg-emerald-600 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span className="hidden sm:inline">Execute Reports</span>
                  <span className="sm:hidden">Execute</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveSection('export')}
                  disabled={lines.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-45 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Export Package</span>
                  <span className="sm:hidden">Export</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto space-y-6">
          {/* Persistent Executive KPI Summary Strip (hidden when workspace is empty) */}
          {lines.length > 0 && (
            <KpiStrip
              pkg={financialPackage}
              currencySymbol={metadata.currencySymbol}
            />
          )}

          {/* Active Workspace Module */}
          {activeSection === 'upload' && (
            <UploadAndMapView
              lines={lines}
              reconciliation={financialPackage.reconciliation}
              adjustments={adjustments}
              openingBalances={openingBalances}
              metadata={metadata}
              dataSource={dataSource}
              sourceLabel={sourceLabel}
              reportsExecuted={reportsExecuted}
              lastExecutedAt={lastExecutedAt}
              canUndoClear={clearedBackup !== null}
              onIngestTrialBalance={handleIngestTrialBalance}
              onClearAllData={handleClearAllData}
              onUndoClear={handleUndoClear}
              onExecuteReports={handleExecuteReports}
              onUpdateLines={handleUpdateLines}
              onUpdateAdjustments={(next) => {
                setAdjustments(next);
                setCommentary(null);
              }}
              onUpdateOpeningBalances={(next) => {
                setOpeningBalances(next);
                setCommentary(null);
              }}
              onUpdateMetadata={setMetadata}
              onLoadSample={handleLoadSample}
            />
          )}

          {/* Empty State Gate for Report Tabs */}
          {showEmptyReportState && (
            <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] px-6 py-14 text-center max-w-2xl mx-auto">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                <FileSpreadsheet className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-lg font-semibold text-[#0F172A] dark:text-white">
                No Trial Balance Loaded
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Your workspace is currently clear. Upload a Trial Balance file (PDF, Excel, CSV, Word, or image) or paste ledger rows, then execute report generation.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveSection('upload')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Go to Upload & Map
                </button>
                {clearedBackup && (
                  <button
                    type="button"
                    onClick={handleUndoClear}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-[#0F172A] dark:text-slate-200 transition-colors"
                  >
                    Undo Clear Data
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Pending Execution Gate for Newly Uploaded / Staged Trial Balance */}
          {showPendingExecutionState && (
            <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-[#0F172A] px-6 py-12 text-center max-w-2xl mx-auto">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#2563EB]">
                <Play className="h-5 w-5 fill-current" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-lg font-semibold text-[#0F172A] dark:text-white">
                Trial Balance Staged — Ready to Execute
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                <span className="font-semibold text-[#0F172A] dark:text-slate-100">{displayEntityName}</span> has{' '}
                <span className="font-semibold fin-num">{financialPackage.reconciliation.lineCount}</span> staged accounts (
                {financialPackage.reconciliation.isBalanced
                  ? `Balanced at ${formatCurrency(financialPackage.reconciliation.totalDebits, sym)}`
                  : `Variance of ${formatCurrency(Math.abs(financialPackage.reconciliation.variance), sym)}`}
                ). Execute the engine to compile IFRS 18 Statements, 23 Ratios, Marginal Costing, Analyst Insights, and Exports.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleExecuteReports}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  Execute & Generate All Reports
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('upload')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-[#0F172A] dark:text-slate-200 transition-colors"
                >
                  Review Mapping & Adjustments
                </button>
              </div>
            </div>
          )}

          {/* Rendered Report Views (only when data is loaded AND executed) */}
          {!showEmptyReportState && !showPendingExecutionState && activeSection === 'statements' && (
            <div className="space-y-5">
              {lastExecutedAt && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0" aria-hidden="true" />
                    <p className="text-xs font-medium text-[#0F172A] dark:text-slate-100">
                      Reports executed for <span className="font-semibold">{displayEntityName}</span> at{' '}
                      <span className="fin-num">{lastExecutedAt}</span> — all statements, ratios, CVP models, and exports are ready.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setActiveSection('ratios')}
                      className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                    >
                      Ratios <ArrowRight className="h-3 w-3" />
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <button
                      type="button"
                      onClick={() => setActiveSection('marginal')}
                      className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                    >
                      Marginal Costing <ArrowRight className="h-3 w-3" />
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <button
                      type="button"
                      onClick={() => setActiveSection('insights')}
                      className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                    >
                      Insights <ArrowRight className="h-3 w-3" />
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <button
                      type="button"
                      onClick={() => setActiveSection('export')}
                      className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                    >
                      Export PDF/Excel <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
              <FinancialStatementsView
                pkg={financialPackage}
                currencySymbol={metadata.currencySymbol}
                companyName={metadata.companyName}
                reportingPeriod={metadata.reportingPeriod}
                onJumpToOpeningBalances={() => setActiveSection('upload')}
              />
            </div>
          )}

          {!showEmptyReportState && !showPendingExecutionState && activeSection === 'ratios' && (
            <RatioAnalysisView ratios={financialPackage.ratios} />
          )}

          {!showEmptyReportState && !showPendingExecutionState && activeSection === 'marginal' && (
            <MarginalCostingView
              base={financialPackage.marginalCosting}
              metadata={metadata}
              onUpdateMetadata={setMetadata}
            />
          )}

          {!showEmptyReportState && !showPendingExecutionState && activeSection === 'insights' && (
            <AnalystInsightsView
              pkg={financialPackage}
              metadata={metadata}
              commentary={commentary}
              onCommentaryChange={setCommentary}
            />
          )}

          {!showEmptyReportState && !showPendingExecutionState && activeSection === 'export' && (
            <ExportCenterView
              metadata={metadata}
              lines={lines}
              adjustments={adjustments}
              openingBalances={openingBalances}
              pkg={financialPackage}
              commentary={commentary}
            />
          )}
        </main>
      </div>
    </div>
  );
}
