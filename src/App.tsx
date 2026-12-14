/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Menu } from 'lucide-react';
import type {
  CompanyMetadata,
  ExecutiveCommentary,
  OpeningBalances,
  TrialBalanceLine,
  YearEndAdjustments,
} from './types/financial';
import { computeFinancialPackage } from './engine/financialEngine';
import { SUPPORTED_CURRENCIES } from './engine/numberParser';
import { MERIDIAN_SAMPLE, type SampleDataset } from './engine/sampleData';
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
}

function loadInitialWorkspace(): PersistedWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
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
        };
      }
    }
  } catch {
    // Fall back to default institutional sample
  }
  return {
    lines: MERIDIAN_SAMPLE.lines,
    adjustments: MERIDIAN_SAMPLE.adjustments,
    openingBalances: MERIDIAN_SAMPLE.openingBalances,
    metadata: MERIDIAN_SAMPLE.metadata,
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

  // Autosave active workspace to localStorage
  useEffect(() => {
    try {
      const payload: PersistedWorkspace = {
        lines,
        adjustments,
        openingBalances,
        metadata,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [lines, adjustments, openingBalances, metadata]);

  // Memoized real-time financial computation engine (zero lag on edits & sliders)
  const financialPackage = useMemo(
    () => computeFinancialPackage(lines, adjustments, openingBalances, metadata),
    [lines, adjustments, openingBalances, metadata]
  );

  const handleLoadSample = (dataset: SampleDataset) => {
    setLines(dataset.lines);
    setAdjustments(dataset.adjustments);
    setOpeningBalances(dataset.openingBalances);
    setMetadata(dataset.metadata);
    setCommentary(null);
  };

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC] transition-colors">
      {/* Left Midnight Navy Sidebar */}
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        reconciliation={financialPackage.reconciliation}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
        onLoadSample={handleLoadSample}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Contextual Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#E2E8F0] dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xs">
          <div className="px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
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
                  {metadata.companyName || 'Untitled Entity'}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 hidden sm:inline">
                  /
                </span>
                <span className="text-slate-500 dark:text-slate-400 truncate hidden sm:inline">
                  {SECTION_LABELS[activeSection]}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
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
              <button
                type="button"
                onClick={() => setActiveSection('export')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Export Package</span>
                <span className="sm:hidden">Export</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto space-y-6">
          {/* Persistent Executive KPI Summary Strip */}
          <KpiStrip
            pkg={financialPackage}
            currencySymbol={metadata.currencySymbol}
          />

          {/* Active Workspace Module */}
          {activeSection === 'upload' && (
            <UploadAndMapView
              lines={lines}
              reconciliation={financialPackage.reconciliation}
              adjustments={adjustments}
              openingBalances={openingBalances}
              metadata={metadata}
              onUpdateLines={(next) => {
                setLines(next);
                setCommentary(null);
              }}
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
              onProceedToStatements={() => setActiveSection('statements')}
            />
          )}

          {activeSection === 'statements' && (
            <FinancialStatementsView
              pkg={financialPackage}
              currencySymbol={metadata.currencySymbol}
              companyName={metadata.companyName}
              reportingPeriod={metadata.reportingPeriod}
              onJumpToOpeningBalances={() => setActiveSection('upload')}
            />
          )}

          {activeSection === 'ratios' && (
            <RatioAnalysisView ratios={financialPackage.ratios} />
          )}

          {activeSection === 'marginal' && (
            <MarginalCostingView
              base={financialPackage.marginalCosting}
              metadata={metadata}
              onUpdateMetadata={setMetadata}
            />
          )}

          {activeSection === 'insights' && (
            <AnalystInsightsView
              pkg={financialPackage}
              metadata={metadata}
              commentary={commentary}
              onCommentaryChange={setCommentary}
            />
          )}

          {activeSection === 'export' && (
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
