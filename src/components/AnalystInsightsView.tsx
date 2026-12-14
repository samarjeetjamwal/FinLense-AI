import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  CompanyMetadata,
  ComputedFinancialPackage,
  ExecutiveCommentary,
} from '../types/financial';
import { formatCurrency, formatPct } from '../engine/numberParser';
import { readApiJson } from '../utils/apiClient';

interface AnalystInsightsViewProps {
  pkg: ComputedFinancialPackage;
  metadata: CompanyMetadata;
  commentary: ExecutiveCommentary | null;
  onCommentaryChange: (c: ExecutiveCommentary | null) => void;
}

export function AnalystInsightsView({
  pkg,
  metadata,
  commentary,
  onCommentaryChange,
}: AnalystInsightsViewProps) {
  const [commonSizeTab, setCommonSizeTab] = useState<'pnl' | 'bs'>('pnl');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const sym = metadata.currencySymbol;
  const { duPont, altmanZ, commonSizePnL, commonSizeBS } = pkg;

  const handleGenerateCommentary = async () => {
    setIsGenerating(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/executive-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ metadata, financialPackage: pkg }),
      });
      const json = await readApiJson<{ commentary: ExecutiveCommentary }>(
        res,
        'Could not generate executive commentary.'
      );
      onCommentaryChange(json.commentary);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Executive commentary request failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  // Map Altman Z-Score onto a 0..100 gauge scale (0 -> 0%, 4.5 -> 100%)
  const zGaugePct =
    altmanZ.zScore !== null
      ? Math.max(0, Math.min(100, (altmanZ.zScore / 4.5) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F172A] dark:text-white">
            Seasoned Financial Analyst Insights
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Common-Size Vertical Analysis, 3-Step & 5-Step DuPont ROE, Altman Z&apos;-Score, and CFO Executive Commentary
          </p>
        </div>

        <button
          type="button"
          disabled={isGenerating || pkg.reconciliation.lineCount === 0}
          onClick={() => void handleGenerateCommentary()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          {isGenerating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {commentary ? 'Regenerate AI Executive Summary' : 'Generate AI Executive Summary'}
        </button>
      </div>

      {/* 1. AI CFO EXECUTIVE SUMMARY */}
      <section className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
              CFO-Grade Executive Financial Commentary
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              AI-synthesized board memorandum grounded strictly in your computed IFRS 18 & IAS 7 figures
            </p>
          </div>
          {commentary && (
            <span className="text-xs text-slate-400">
              Generated {new Date(commentary.generatedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/20 px-4 py-3 text-xs text-[#EF4444] dark:text-rose-400"
          >
            {errorMsg}
          </div>
        )}

        {isGenerating && (
          <div className="mt-5 space-y-3 animate-pulse">
            <div className="h-5 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
            <div className="h-4 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
        )}

        {!commentary && !isGenerating && (
          <div className="py-8 text-center">
            <p className="text-sm font-medium text-[#0F172A] dark:text-slate-200">
              Generate an institutional board briefing from your current Trial Balance
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-lg mx-auto">
              Synthesizes Key Financial Strengths, Red Flags & Risk Areas, Working Capital Efficiency, Profitability Drivers, and prioritized Strategic Recommendations. Included automatically in PDF and Word exports once generated.
            </p>
          </div>
        )}

        {commentary && !isGenerating && (
          <div className="mt-4 space-y-5">
            <div>
              <h4 className="text-base font-bold text-[#2563EB] dark:text-blue-400">
                {commentary.headline}
              </h4>
              <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {commentary.executiveOverview}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div>
                <h5 className="text-xs font-semibold text-[#10B981] flex items-center gap-1.5 mb-2">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Key Financial Strengths
                </h5>
                <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {commentary.keyStrengths.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h5 className="text-xs font-semibold text-[#EF4444] flex items-center gap-1.5 mb-2">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Red Flags & Risk Areas
                </h5>
                <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {commentary.redFlagsAndRisks.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div>
                <h5 className="text-xs font-semibold text-[#0F172A] dark:text-white mb-1.5">
                  Working Capital & Cash Efficiency
                </h5>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {commentary.workingCapitalEfficiency}
                </p>
              </div>
              <div>
                <h5 className="text-xs font-semibold text-[#0F172A] dark:text-white mb-1.5">
                  Profitability Drivers
                </h5>
                <ul className="space-y-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300 list-disc pl-4">
                  {commentary.profitabilityDrivers.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>

            {commentary.strategicRecommendations.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <h5 className="text-xs font-semibold text-[#0F172A] dark:text-white mb-2.5">
                  Actionable Strategic Recommendations
                </h5>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-4 w-28">Horizon</th>
                        <th className="py-2 px-3">Recommended Action</th>
                        <th className="py-2 pl-3">Expected Financial Impact</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {commentary.strategicRecommendations.map((rec, idx) => (
                        <tr key={idx}>
                          <td className="py-2.5 pr-4 font-semibold text-[#2563EB] dark:text-blue-400 whitespace-nowrap">
                            {rec.priority}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-[#0F172A] dark:text-slate-100">
                            {rec.action}
                          </td>
                          <td className="py-2.5 pl-3 text-slate-600 dark:text-slate-300">
                            {rec.expectedImpact}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. DUPONT ROE DECOMPOSITION + ALTMAN Z'-SCORE */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* DuPont Analysis */}
        <div className="xl:col-span-7 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
              DuPont Return on Equity (ROE) Decomposition
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              3-Step and 5-Step structural drivers of shareholder return
            </p>

            {/* 3-Step Formula Chain */}
            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-3">
                3-Step DuPont Identity
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Net Profit Margin</p>
                  <p className="mt-1 text-lg font-bold fin-num text-[#0F172A] dark:text-white">
                    {formatPct(duPont.netProfitMarginPct)}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">× Asset Turnover</p>
                  <p className="mt-1 text-lg font-bold fin-num text-[#0F172A] dark:text-white">
                    {duPont.assetTurnover !== null ? `${duPont.assetTurnover.toFixed(2)}x` : 'N/A'}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">× Equity Multiplier</p>
                  <p className="mt-1 text-lg font-bold fin-num text-[#0F172A] dark:text-white">
                    {duPont.equityMultiplier !== null ? `${duPont.equityMultiplier.toFixed(2)}x` : 'N/A'}
                  </p>
                </div>
                <div className="rounded-lg bg-[#0F172A] dark:bg-[#2563EB] p-3 text-white">
                  <p className="text-[11px] text-slate-300 dark:text-blue-100">= Ending ROE</p>
                  <p className="mt-1 text-lg font-bold fin-num">
                    {formatPct(duPont.roe3StepPct)}
                  </p>
                </div>
              </div>
            </div>

            {/* 5-Step Extended Decomposition */}
            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-3">
                5-Step Extended DuPont Identity (Isolating Tax & Interest Burden)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                {[
                  { label: 'Tax Burden', formula: 'NI ÷ EBT', val: duPont.taxBurden !== null ? `${duPont.taxBurden.toFixed(2)}x` : 'N/A' },
                  { label: 'Interest Burden', formula: 'EBT ÷ EBIT', val: duPont.interestBurden !== null ? `${duPont.interestBurden.toFixed(2)}x` : 'N/A' },
                  { label: 'EBIT Margin', formula: 'EBIT ÷ Rev', val: formatPct(duPont.operatingMarginPct) },
                  { label: 'Asset Turnover', formula: 'Rev ÷ Assets', val: duPont.assetTurnover !== null ? `${duPont.assetTurnover.toFixed(2)}x` : 'N/A' },
                  { label: 'Leverage', formula: 'Assets ÷ Eq', val: duPont.equityMultiplier !== null ? `${duPont.equityMultiplier.toFixed(2)}x` : 'N/A' },
                ].map((step) => (
                  <div key={step.label} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex flex-col justify-between">
                    <div>
                      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300 leading-tight">
                        {step.label}
                      </p>
                      <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                        {step.formula}
                      </p>
                    </div>
                    <p className="mt-1.5 text-sm font-bold fin-num text-[#0F172A] dark:text-white">
                      {step.val}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <p className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-[#0F172A] dark:text-white">Primary ROE Driver:</span>{' '}
            {duPont.primaryDriver}
          </p>
        </div>

        {/* Altman Z'-Score */}
        <div className="xl:col-span-5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Altman Z&apos;-Score (Solvency & Distress Model)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Private-entity book-equity credit risk discriminant score
                </p>
              </div>
              <div className="text-right shrink-0">
                <p
                  className={`text-2xl font-bold fin-num whitespace-nowrap ${
                    altmanZ.zone === 'Safe'
                      ? 'text-[#10B981]'
                      : altmanZ.zone === 'Grey'
                        ? 'text-[#F59E0B]'
                        : altmanZ.zone === 'Distress'
                          ? 'text-[#EF4444]'
                          : 'text-slate-400'
                  }`}
                >
                  {altmanZ.zScore !== null ? altmanZ.zScore.toFixed(2) : 'N/A'}
                </p>
                <p
                  className={`inline-flex items-center justify-end gap-1 text-xs font-semibold whitespace-nowrap ${
                    altmanZ.zone === 'Safe'
                      ? 'text-[#10B981]'
                      : altmanZ.zone === 'Grey'
                        ? 'text-[#F59E0B]'
                        : altmanZ.zone === 'Distress'
                          ? 'text-[#EF4444]'
                          : 'text-slate-400'
                  }`}
                >
                  {altmanZ.zone === 'Safe' ? (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {altmanZ.zone} Zone
                </p>
              </div>
            </div>

            {/* Visual Threshold Gauge Bar */}
            <div className="mt-4">
              <div className="relative h-2.5 w-full rounded-full overflow-hidden flex">
                <div className="h-full bg-[#EF4444]/80" style={{ width: '27.3%' }} title="Distress (< 1.23)" />
                <div className="h-full bg-[#F59E0B]/80" style={{ width: '37.1%' }} title="Grey Zone (1.23 - 2.90)" />
                <div className="h-full bg-[#10B981]/80" style={{ width: '35.6%' }} title="Safe (> 2.90)" />
              </div>
              <div className="relative h-4 mt-1">
                <div
                  className="absolute -translate-x-1/2 top-0 w-0 h-0 border-l-[5px] border-r-[5px] border-b-[7px] border-l-transparent border-r-transparent border-b-[#0F172A] dark:border-b-white transition-all"
                  style={{ left: `${zGaugePct}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] fin-num text-slate-500 dark:text-slate-400">
                <span>0.0 (Distress)</span>
                <span>1.23</span>
                <span>2.90 (Safe)</span>
                <span>4.5+</span>
              </div>
            </div>

            {/* X1-X5 Component Breakdown */}
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {[
                ['X1 · Working Capital / Assets (×0.717)', altmanZ.x1WorkingCapitalToAssets],
                ['X2 · Retained Earnings / Assets (×0.847)', altmanZ.x2RetainedEarningsToAssets],
                ['X3 · EBIT / Total Assets (×3.107)', altmanZ.x3EbitToAssets],
                ['X4 · Book Equity / Liabilities (×0.420)', altmanZ.x4EquityToLiabilities],
                ['X5 · Revenue / Total Assets (×0.998)', altmanZ.x5SalesToAssets],
              ].map(([label, val]) => (
                <div key={String(label)} className="py-1.5 flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">{label}</span>
                  <span className="fin-num font-semibold text-[#0F172A] dark:text-white">
                    {val !== null && typeof val === 'number' ? val.toFixed(3) : 'N/A'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <p className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
            {altmanZ.explanation}
          </p>
        </div>
      </div>

      {/* 3. COMMON-SIZE FINANCIAL STATEMENTS (VERTICAL ANALYSIS) */}
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
              Common-Size Financial Statements (Vertical Analysis)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {commonSizeTab === 'pnl'
                ? 'Every IFRS 18 Profit & Loss line item expressed as a percentage of Operating Revenue'
                : 'Every Balance Sheet line item expressed as a percentage of Total Assets'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setCommonSizeTab('pnl')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                commonSizeTab === 'pnl'
                  ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              P&amp;L (% of Revenue)
            </button>
            <button
              type="button"
              onClick={() => setCommonSizeTab('bs')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                commonSizeTab === 'bs'
                  ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Balance Sheet (% of Assets)
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-5">Line Item</th>
                <th className="py-2.5 px-4 text-right w-40">Amount ({sym})</th>
                <th className="py-2.5 px-4 text-right w-28">Vertical %</th>
                <th className="py-2.5 px-5 w-48 hidden md:table-cell">Proportion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {(commonSizeTab === 'pnl' ? commonSizePnL : commonSizeBS).map((row, idx) => {
                const absPct = Math.min(100, Math.abs(row.pct ?? 0));
                return (
                  <tr
                    key={idx}
                    className={
                      row.isTotal
                        ? 'bg-slate-100/80 dark:bg-slate-800/70 font-bold text-[#0F172A] dark:text-white'
                        : row.isSubtotal
                          ? 'bg-slate-50/60 dark:bg-slate-800/30 font-semibold text-[#0F172A] dark:text-white'
                          : 'text-slate-700 dark:text-slate-300'
                    }
                  >
                    <td className="py-2.5 px-5">{row.label}</td>
                    <td className="py-2.5 px-4 text-right fin-num">
                      {formatCurrency(row.amount, sym, { accountingNegative: true })}
                    </td>
                    <td className="py-2.5 px-4 text-right fin-num text-xs">
                      {formatPct(row.pct)}
                    </td>
                    <td className="py-2.5 px-5 hidden md:table-cell">
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            (row.pct ?? 0) < 0 ? 'bg-[#EF4444]' : row.isTotal ? 'bg-[#10B981]' : 'bg-[#2563EB]'
                          }`}
                          style={{ width: `${absPct}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
