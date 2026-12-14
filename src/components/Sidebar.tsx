import React from 'react';
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  Gauge,
  Moon,
  Scale,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DataSource, ReconciliationSummary } from '../types/financial';
import { SAMPLE_DATASETS, type SampleDataset } from '../engine/sampleData';

export type NavSectionId =
  | 'upload'
  | 'statements'
  | 'ratios'
  | 'marginal'
  | 'insights'
  | 'export';

interface SidebarProps {
  activeSection: NavSectionId;
  onSelectSection: (section: NavSectionId) => void;
  reconciliation: ReconciliationSummary;
  dataSource: DataSource;
  reportsExecuted: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onLoadSample: (dataset: SampleDataset) => void;
  onClearData: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'upload', label: 'Upload & Map', icon: Upload },
  { id: 'statements', label: 'Financial Statements', icon: FileSpreadsheet },
  { id: 'ratios', label: 'Ratio Analysis', icon: Gauge },
  { id: 'marginal', label: 'Marginal Costing', icon: BarChart3 },
  { id: 'insights', label: 'Analyst Insights', icon: Sparkles },
  { id: 'export', label: 'Export Center', icon: Download },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  reconciliation,
  dataSource,
  reportsExecuted,
  isDark,
  onToggleTheme,
  onLoadSample,
  onClearData,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const datasetStatusLabel =
    dataSource === 'blank' || reconciliation.lineCount === 0
      ? 'Blank Workspace'
      : dataSource === 'sample'
        ? 'Sample Dataset'
        : reportsExecuted
          ? 'Reports Executed'
          : 'Staged · Pending Run';

  const datasetStatusClass =
    dataSource === 'blank' || reconciliation.lineCount === 0
      ? 'text-slate-400'
      : dataSource === 'sample'
        ? 'text-amber-400'
        : reportsExecuted
          ? 'text-[#10B981]'
          : 'text-sky-400';

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0F172A] text-slate-100 select-none">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-5 py-5 border-b border-slate-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white">
            <Scale className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="text-base font-bold tracking-tight text-white whitespace-nowrap">
            FinLens AI
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-[#2563EB]"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Main Navigation */}
      <nav aria-label="Primary sections" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#2563EB] ${
                isActive
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        {/* Sample Loader Quick Access */}
        <div className="pt-6 mt-6 border-t border-slate-800/80 px-2">
          <p className="text-xs font-medium text-slate-400 mb-2.5 px-1">
            Sample Trial Balances
          </p>
          <div className="space-y-1.5">
            {SAMPLE_DATASETS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => {
                  onLoadSample(sample);
                  onCloseMobile();
                }}
                className="w-full text-left px-2.5 py-2 rounded-lg border border-slate-800 bg-slate-900/60 hover:bg-slate-800 hover:border-slate-700 transition-colors focus-visible:outline-2 focus-visible:outline-[#2563EB]"
              >
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {sample.label}
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {sample.subtitle}
                </div>
              </button>
            ))}
          </div>

          {reconciliation.lineCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearData();
                onCloseMobile();
              }}
              className="mt-3 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-rose-500/30 bg-rose-950/30 hover:bg-rose-950/60 hover:border-rose-500/50 text-xs font-medium text-rose-300 transition-colors focus-visible:outline-2 focus-visible:outline-rose-500"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear Old Data</span>
            </button>
          )}
        </div>
      </nav>

      {/* Bottom Controls: Dataset Status, Ledger Balance & Theme Switch */}
      <div className="p-4 border-t border-slate-800/80 space-y-2.5">
        <div className="text-xs text-slate-400 flex items-center justify-between px-1">
          <span>Workspace</span>
          <span className={`font-semibold ${datasetStatusClass}`}>
            {datasetStatusLabel}
          </span>
        </div>

        <div className="text-xs text-slate-400 flex items-center justify-between px-1">
          <span>Ledger Status</span>
          <span
            className={`font-semibold ${
              reconciliation.lineCount === 0
                ? 'text-slate-400'
                : reconciliation.isBalanced
                  ? 'text-[#10B981]'
                  : 'text-[#EF4444]'
            }`}
          >
            {reconciliation.lineCount === 0
              ? 'No Data'
              : reconciliation.isBalanced
                ? 'Balanced'
                : 'Out of Balance'}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-slate-800 bg-slate-900/70 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-[#2563EB]"
        >
          <span>{isDark ? 'Light Appearance' : 'Dark Appearance'}</span>
          {isDark ? (
            <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4 text-slate-300" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0 border-r border-slate-800">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
