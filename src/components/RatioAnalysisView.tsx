import React, { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, MinusCircle } from 'lucide-react';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import type { FinancialRatio, RatioCategory, RatioHealth } from '../types/financial';

interface RatioAnalysisViewProps {
  ratios: FinancialRatio[];
}

const CATEGORIES: Array<'All' | RatioCategory> = [
  'All',
  'Liquidity',
  'Profitability',
  'Solvency',
  'Efficiency',
];

function HealthIndicator({ health }: { health: RatioHealth }) {
  if (health === 'Healthy') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#10B981] dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        Healthy
      </span>
    );
  }
  if (health === 'Caution') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F59E0B] dark:text-amber-400 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Caution
      </span>
    );
  }
  if (health === 'Risk') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#EF4444] dark:text-rose-400 whitespace-nowrap">
        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
        Risk
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 whitespace-nowrap">
      <MinusCircle className="h-3.5 w-3.5" aria-hidden="true" />
      N/A
    </span>
  );
}

export function RatioAnalysisView({ ratios }: RatioAnalysisViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<'All' | RatioCategory>('All');

  const filtered = useMemo(
    () =>
      selectedCategory === 'All'
        ? ratios
        : ratios.filter((r) => r.category === selectedCategory),
    [ratios, selectedCategory]
  );

  const summaryCounts = useMemo(() => {
    let healthy = 0;
    let caution = 0;
    let risk = 0;
    for (const r of ratios) {
      if (r.health === 'Healthy') healthy++;
      else if (r.health === 'Caution') caution++;
      else if (r.health === 'Risk') risk++;
    }
    return { healthy, caution, risk };
  }, [ratios]);

  const radarData = useMemo(() => {
    const groups: RatioCategory[] = ['Liquidity', 'Profitability', 'Solvency', 'Efficiency'];
    return groups.map((cat) => {
      const items = ratios.filter((r) => r.category === cat && r.health !== 'N/A');
      const avg =
        items.length > 0
          ? Math.round(items.reduce((s, x) => s + x.radarScore, 0) / items.length)
          : 0;
      return { dimension: cat, score: avg, fullMark: 100 };
    });
  }, [ratios]);

  return (
    <div className="space-y-6">
      {/* Header & Category Filter */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F172A] dark:text-white">
            Comprehensive Financial Ratio Analysis Suite
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            23 institutional ratios across Liquidity, Profitability, Solvency, and Efficiency with benchmarks & CFA interpretations
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Filter ratio categories"
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
        >
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              role="tab"
              type="button"
              aria-selected={selectedCategory === cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                selectedCategory === cat
                  ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Top Analytical Overview: Radar Profile + Health Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
            Four-Pillar Financial Health Radar
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-2">
            Normalized institutional benchmark index (0–100) by ratio pillar
          </p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart cx="50%" cy="50%" outerRadius="74%" data={radarData}>
                <PolarGrid stroke="#CBD5E1" strokeOpacity={0.5} />
                <PolarAngleAxis dataKey="dimension" tick={{ fontSize: 12, fill: '#64748B', fontWeight: 500 }} />
                <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fontSize: 10, fill: '#94A3B8' }} />
                <Tooltip
                  formatter={(v: unknown) => [`${v}/100`, 'Pillar Score']}
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                />
                <Radar
                  name="Health Index"
                  dataKey="score"
                  stroke="#2563EB"
                  fill="#2563EB"
                  fillOpacity={0.22}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
              Ratio Health Scorecard Summary
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Distribution of evaluated ratios against institutional credit & equity thresholds
            </p>

            <div className="mt-5 grid grid-cols-3 gap-4 border-t border-b border-slate-100 dark:border-slate-800 py-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Healthy Ratios</p>
                <p className="mt-1 text-2xl font-bold fin-num text-[#10B981]">{summaryCounts.healthy}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Caution Watch</p>
                <p className="mt-1 text-2xl font-bold fin-num text-[#F59E0B]">{summaryCounts.caution}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Risk Flagged</p>
                <p className="mt-1 text-2xl font-bold fin-num text-[#EF4444]">{summaryCounts.risk}</p>
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {radarData.map((d) => (
              <div key={d.dimension} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{d.dimension}</span>
                  <span className="fin-num font-semibold text-[#0F172A] dark:text-white">{d.score} / 100</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#2563EB] transition-all duration-200"
                    style={{ width: `${d.score}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Detailed Ratio Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((ratio) => (
          <article
            key={ratio.id}
            className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {ratio.category} · Benchmark {ratio.benchmark}
                </span>
                <HealthIndicator health={ratio.health} />
              </div>

              <div className="mt-2 flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  {ratio.name}
                </h3>
                <span className="text-xl font-bold fin-num text-[#0F172A] dark:text-white shrink-0">
                  {ratio.formattedValue}
                </span>
              </div>

              <p className="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {ratio.formula}
              </p>
            </div>

            <p className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {ratio.interpretation}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
