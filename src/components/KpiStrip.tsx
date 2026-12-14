import React from 'react';
import type { ComputedFinancialPackage } from '../types/financial';
import { formatCurrency, formatPct } from '../engine/numberParser';

interface KpiStripProps {
  pkg: ComputedFinancialPackage;
  currencySymbol: string;
}

export function KpiStrip({ pkg, currencySymbol }: KpiStripProps) {
  const { incomeStatement, marginalCosting, ratios } = pkg;
  const grossMarginRatio = ratios.find((r) => r.id === 'gross-margin');
  const currentRatio = ratios.find((r) => r.id === 'current-ratio');

  const kpis = [
    {
      label: 'Revenue (Operating)',
      value: formatCurrency(incomeStatement.revenueFromOperations, currencySymbol, { compact: true }),
      subtext: `Total ${formatCurrency(incomeStatement.totalRevenue, currencySymbol, { compact: true })}`,
      tone: 'neutral' as const,
    },
    {
      label: 'Net Profit (PAT)',
      value: formatCurrency(incomeStatement.netProfit, currencySymbol, { compact: true }),
      subtext: `Operating ${formatCurrency(incomeStatement.operatingProfit, currencySymbol, { compact: true })}`,
      tone: incomeStatement.netProfit >= 0 ? ('positive' as const) : ('negative' as const),
    },
    {
      label: 'Gross Margin',
      value: grossMarginRatio?.formattedValue ?? 'N/A',
      subtext: `EBITDA ${ratios.find((r) => r.id === 'ebitda-margin')?.formattedValue ?? 'N/A'}`,
      tone:
        grossMarginRatio?.health === 'Healthy'
          ? ('positive' as const)
          : grossMarginRatio?.health === 'Caution'
            ? ('warning' as const)
            : ('neutral' as const),
    },
    {
      label: 'Current Ratio',
      value: currentRatio?.formattedValue ?? 'N/A',
      subtext: `Quick ${ratios.find((r) => r.id === 'quick-ratio')?.formattedValue ?? 'N/A'}`,
      tone:
        currentRatio?.health === 'Healthy'
          ? ('positive' as const)
          : currentRatio?.health === 'Caution'
            ? ('warning' as const)
            : currentRatio?.health === 'Risk'
              ? ('negative' as const)
              : ('neutral' as const),
    },
    {
      label: 'Break-Even Point',
      value: formatCurrency(marginalCosting.breakEvenSales, currencySymbol, { compact: true }),
      subtext: `P/V Ratio ${formatPct(marginalCosting.pvRatioPct)}`,
      tone: 'neutral' as const,
    },
    {
      label: 'Margin of Safety',
      value: formatPct(marginalCosting.marginOfSafetyPct),
      subtext: formatCurrency(marginalCosting.marginOfSafetyValue, currencySymbol, { compact: true }),
      tone:
        (marginalCosting.marginOfSafetyPct ?? 0) >= 25
          ? ('positive' as const)
          : (marginalCosting.marginOfSafetyPct ?? 0) > 0
            ? ('warning' as const)
            : ('negative' as const),
    },
  ];

  const toneText = {
    positive: 'text-[#10B981] dark:text-emerald-400',
    warning: 'text-[#F59E0B] dark:text-amber-400',
    negative: 'text-[#EF4444] dark:text-rose-400',
    neutral: 'text-[#0F172A] dark:text-slate-100',
  };

  return (
    <section
      aria-label="Key financial indicators"
      className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3"
    >
      {kpis.map((kpi) => (
        <div
          key={kpi.label}
          className="rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] px-4 py-3.5"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
            {kpi.label}
          </p>
          <p className={`mt-1 text-xl font-bold tracking-tight fin-num truncate ${toneText[kpi.tone]}`}>
            {kpi.value}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 fin-num truncate">
            {kpi.subtext}
          </p>
        </div>
      ))}
    </section>
  );
}
