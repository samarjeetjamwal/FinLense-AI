import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ComputedFinancialPackage } from '../types/financial';
import { formatCurrency, formatPct } from '../engine/numberParser';

interface FinancialStatementsViewProps {
  pkg: ComputedFinancialPackage;
  currencySymbol: string;
  companyName: string;
  reportingPeriod: string;
  onJumpToOpeningBalances: () => void;
}

type StatementTab = 'pnl' | 'balance_sheet' | 'cash_flow' | 'fund_flow';

export function FinancialStatementsView({
  pkg,
  currencySymbol,
  companyName,
  reportingPeriod,
  onJumpToOpeningBalances,
}: FinancialStatementsViewProps) {
  const [activeTab, setActiveTab] = useState<StatementTab>('pnl');
  const sym = currencySymbol;
  const { incomeStatement: pnl, balanceSheet: bs, cashFlow: cf, fundFlow: ff } = pkg;

  // Build true Waterfall chart data (base transparent offset + visible bar delta)
  const waterfallData = useMemo(() => {
    const rev = pnl.revenueFromOperations;
    const cogs = pnl.cogs;
    const gp = pnl.grossProfit;
    const opex = pnl.operatingExpensesExclDep;
    const dep = pnl.depreciationAndAmortization;
    const opProfit = pnl.operatingProfit;
    const invInc = pnl.investingIncome;
    const finCost = pnl.financeCosts;
    const tax = pnl.taxExpense;
    const net = pnl.netProfit;

    const steps = [
      { name: 'Op. Revenue', base: 0, value: rev, actual: rev, fill: '#2563EB' },
      { name: 'COGS', base: Math.min(rev, gp), value: Math.abs(cogs), actual: -cogs, fill: '#EF4444' },
      { name: 'Gross Profit', base: 0, value: Math.max(0, gp), actual: gp, fill: '#0F172A' },
      { name: 'OpEx', base: Math.min(gp, pnl.ebitda), value: Math.abs(opex), actual: -opex, fill: '#F59E0B' },
      { name: 'D&A', base: Math.min(pnl.ebitda, opProfit), value: Math.abs(dep), actual: -dep, fill: '#F59E0B' },
      { name: 'Op. Profit', base: 0, value: Math.max(0, opProfit), actual: opProfit, fill: '#2563EB' },
      ...(invInc !== 0
        ? [{ name: 'Investing Inc.', base: Math.min(opProfit, pnl.profitBeforeFinancingAndTax), value: Math.abs(invInc), actual: invInc, fill: '#10B981' }]
        : []),
      { name: 'Finance Cost', base: Math.min(pnl.profitBeforeFinancingAndTax, pnl.ebt), value: Math.abs(finCost), actual: -finCost, fill: '#EF4444' },
      { name: 'Tax', base: Math.min(pnl.ebt, net), value: Math.abs(tax), actual: -tax, fill: '#EF4444' },
      { name: 'Net Profit', base: 0, value: Math.max(0, net), actual: net, fill: net >= 0 ? '#10B981' : '#EF4444' },
    ];
    return steps;
  }, [pnl]);

  // Balance sheet composition chart data
  const bsCompositionData = useMemo(
    () => [
      {
        side: 'Assets',
        'Non-Current Assets': Math.max(0, bs.totalNonCurrentAssets),
        'Current Assets': Math.max(0, bs.totalCurrentAssets),
        Equity: 0,
        'Non-Current Liab.': 0,
        'Current Liab.': 0,
      },
      {
        side: 'Equity & Liabilities',
        'Non-Current Assets': 0,
        'Current Assets': 0,
        Equity: Math.max(0, bs.totalShareholdersFunds),
        'Non-Current Liab.': Math.max(0, bs.totalNonCurrentLiabilities),
        'Current Liab.': Math.max(0, bs.totalCurrentLiabilities),
      },
    ],
    [bs]
  );

  const tabs: Array<{ id: StatementTab; label: string }> = [
    { id: 'pnl', label: 'Profit & Loss (IFRS 18)' },
    { id: 'balance_sheet', label: 'Balance Sheet' },
    { id: 'cash_flow', label: 'Cash Flow (IAS 7)' },
    { id: 'fund_flow', label: 'Fund Flow' },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Statement Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F172A] dark:text-white">
            Automated Financial Statements
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {companyName} · {reportingPeriod} · Conforms to IFRS 18 & IAS 7 (Amended)
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Financial statement views"
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={activeTab === t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === t.id
                  ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. STATEMENT OF PROFIT OR LOSS (IFRS 18) */}
      {activeTab === 'pnl' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Statement of Profit or Loss (IFRS 18 Structure)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Defined Operating, Investing, Financing, and Income Taxes categories with mandatory IFRS 18 subtotals
                </p>
              </div>
              <span className="text-xs font-medium text-[#2563EB] dark:text-blue-400">
                IFRS 18 Compliant
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                    <th className="py-2.5 px-5">Particulars</th>
                    <th className="py-2.5 px-4 text-right w-40">Amount ({sym})</th>
                    <th className="py-2.5 px-4 text-right w-28">% of Rev</th>
                    <th className="py-2.5 px-4 w-48 hidden sm:table-cell">Standard Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
                  {pnl.lines.map((line, idx) => {
                    if (line.isCategoryHeader) {
                      return (
                        <tr key={idx} className="bg-slate-50/90 dark:bg-slate-900/70">
                          <td colSpan={3} className="py-2 px-5 text-xs font-bold text-[#2563EB] dark:text-blue-400">
                            {line.label}
                          </td>
                          <td className="py-2 px-4 text-xs text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                            {line.ifrsTag}
                          </td>
                        </tr>
                      );
                    }
                    const padClass = line.indent === 2 ? 'pl-12' : line.indent === 1 ? 'pl-8' : 'pl-5';
                    return (
                      <tr
                        key={idx}
                        className={
                          line.isTotal
                            ? 'bg-[#0F172A] text-white font-bold'
                            : line.isSubtotal
                              ? 'bg-slate-50/60 dark:bg-slate-800/40 font-semibold text-[#0F172A] dark:text-white'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50/50 dark:hover:bg-slate-800/20'
                        }
                      >
                        <td className={`py-2.5 pr-4 ${padClass}`}>{line.label}</td>
                        <td
                          className={`py-2.5 px-4 text-right fin-num ${
                            line.isTotal
                              ? 'text-white'
                              : line.amount < 0
                                ? 'text-[#EF4444] dark:text-rose-400'
                                : ''
                          }`}
                        >
                          {formatCurrency(line.amount, sym, { accountingNegative: true })}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right fin-num text-xs ${
                            line.isTotal ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatPct(line.pctOfBase)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-xs hidden sm:table-cell ${
                            line.isTotal
                              ? 'text-slate-300'
                              : line.ifrsTag?.includes('Mandatory')
                                ? 'text-[#2563EB] dark:text-blue-400 font-medium'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {line.ifrsTag ?? ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Revenue-to-Net-Profit Waterfall Chart */}
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                Revenue-to-Net-Profit Waterfall Bridge
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Visualizes earnings conversion from Operating Revenue through IFRS 18 Operating Profit to Net Profit
              </p>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={waterfallData} margin={{ top: 10, right: 16, left: 10, bottom: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.45} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                    angle={-15}
                    textAnchor="end"
                    height={46}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatCurrency(Number(v), sym, { compact: true })}
                  />
                  <Tooltip
                    formatter={(_val: unknown, _name: unknown, props: { payload?: { actual: number } }) => [
                      formatCurrency(props?.payload?.actual ?? 0, sym, { accountingNegative: true }),
                      'Amount',
                    ]}
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="base" stackId="wf" fill="transparent" isAnimationActive={false} />
                  <Bar dataKey="value" stackId="wf" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    {waterfallData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* 2. BALANCE SHEET (STATEMENT OF FINANCIAL POSITION) */}
      {activeTab === 'balance_sheet' && (
        <div className="space-y-6">
          {/* Live Balance Sheet Verification Banner */}
          <div
            className={`rounded-xl border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
              bs.isBalanced
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20'
                : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {bs.isBalanced ? (
                <CheckCircle2 className="h-5 w-5 text-[#10B981]" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-[#EF4444]" aria-hidden="true" />
              )}
              <span className="text-sm font-semibold text-[#0F172A] dark:text-white">
                {bs.isBalanced
                  ? 'Balance Sheet Verified — Total Assets Equal Total Equity & Liabilities'
                  : `Balance Sheet Difference: ${formatCurrency(bs.balanceDifference, sym)} (Reconcile Trial Balance first)`}
              </span>
            </div>
            <span className="text-xs font-semibold fin-num text-slate-700 dark:text-slate-300">
              Assets: {formatCurrency(bs.totalAssets, sym)} = Equity & Liab: {formatCurrency(bs.totalEquityAndLiabilities, sym)}
            </span>
          </div>

          {/* Two-Column Assets vs Equity & Liabilities */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
            {/* Assets */}
            <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Assets (Non-Current & Current)
                </h3>
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-5">Line Item</th>
                    <th className="py-2 px-4 text-right">Amount ({sym})</th>
                    <th className="py-2 px-4 text-right">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {bs.assetsLines.map((line, idx) => (
                    <tr
                      key={idx}
                      className={
                        line.isTotal
                          ? 'bg-[#0F172A] text-white font-bold'
                          : line.isSubtotal
                            ? 'bg-slate-50/70 dark:bg-slate-800/40 font-semibold text-[#0F172A] dark:text-white'
                            : 'text-slate-700 dark:text-slate-300'
                      }
                    >
                      <td className={`py-2.5 pr-3 ${line.indent ? 'pl-8' : 'pl-5'}`}>{line.label}</td>
                      <td className="py-2.5 px-4 text-right fin-num">
                        {formatCurrency(line.amount, sym, { accountingNegative: true })}
                      </td>
                      <td className={`py-2.5 px-4 text-right fin-num text-xs ${line.isTotal ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>
                        {formatPct(line.pctOfBase)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Equity & Liabilities */}
            <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Equity & Liabilities (IFRS 18)
                </h3>
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-5">Line Item</th>
                    <th className="py-2 px-4 text-right">Amount ({sym})</th>
                    <th className="py-2 px-4 text-right">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {bs.equityAndLiabilitiesLines.map((line, idx) => (
                    <tr
                      key={idx}
                      className={
                        line.isTotal
                          ? 'bg-[#0F172A] text-white font-bold'
                          : line.isSubtotal
                            ? 'bg-slate-50/70 dark:bg-slate-800/40 font-semibold text-[#0F172A] dark:text-white'
                            : 'text-slate-700 dark:text-slate-300'
                      }
                    >
                      <td className={`py-2.5 pr-3 ${line.indent ? 'pl-8' : 'pl-5'}`}>{line.label}</td>
                      <td className="py-2.5 px-4 text-right fin-num">
                        {formatCurrency(line.amount, sym, { accountingNegative: true })}
                      </td>
                      <td className={`py-2.5 px-4 text-right fin-num text-xs ${line.isTotal ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>
                        {formatPct(line.pctOfBase)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Balance Sheet Composition Stacked Bar Chart */}
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white mb-1">
              Balance Sheet Capital & Asset Composition
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Structural comparison of Asset deployment versus Equity and Debt funding sources
            </p>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bsCompositionData} layout="vertical" margin={{ top: 8, right: 24, left: 24, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.4} horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickFormatter={(v) => formatCurrency(Number(v), sym, { compact: true })}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="side"
                    width={130}
                    tick={{ fontSize: 12, fill: '#475569', fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(val: unknown) => formatCurrency(Number(val), sym)}
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="Non-Current Assets" stackId="a" fill="#0F172A" isAnimationActive={false} />
                  <Bar dataKey="Current Assets" stackId="a" fill="#2563EB" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                  <Bar dataKey="Equity" stackId="a" fill="#10B981" isAnimationActive={false} />
                  <Bar dataKey="Non-Current Liab." stackId="a" fill="#F59E0B" isAnimationActive={false} />
                  <Bar dataKey="Current Liab." stackId="a" fill="#EF4444" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* 3. STATEMENT OF CASH FLOWS (IAS 7 AS AMENDED BY IFRS 18) */}
      {activeTab === 'cash_flow' && (
        <div className="space-y-5">
          {/* Mode Banner & IAS 7 Assumptions */}
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <Info className="h-4 w-4 text-[#2563EB] mt-0.5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                  {cf.mode === 'comparative'
                    ? 'Full Multi-Period Comparative Cash Flow Statement (IAS 7 as Amended by IFRS 18)'
                    : 'Single-Period Estimated Cash Bridge (IAS 7 as Amended by IFRS 18)'}
                </p>
                <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-0.5 list-disc pl-4">
                  {cf.assumptions.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                </ul>
              </div>
            </div>
            {cf.mode === 'estimated_single_period' && (
              <button
                type="button"
                onClick={onJumpToOpeningBalances}
                className="px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                Add Opening Balances
              </button>
            )}
          </div>

          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-5">IAS 7 Cash Flow Activity</th>
                  <th className="py-2.5 px-5 text-right w-44">Amount ({sym})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                <tr className="bg-slate-50/90 dark:bg-slate-900/70">
                  <td colSpan={2} className="py-2 px-5 text-xs font-bold text-[#2563EB] dark:text-blue-400">
                    A. Cash Flows from Operating Activities (Indirect Method — Starting from IFRS 18 Operating Profit)
                  </td>
                </tr>
                {cf.operatingActivities.map((item, idx) => (
                  <tr key={`op-${idx}`} className={item.isSubtotal ? 'bg-slate-50/60 dark:bg-slate-800/40 font-semibold text-[#0F172A] dark:text-white' : 'text-slate-700 dark:text-slate-300'}>
                    <td className={`py-2.5 pr-4 ${item.indent ? 'pl-8' : 'pl-5'}`}>{item.label}</td>
                    <td className={`py-2.5 px-5 text-right fin-num ${item.amount < 0 ? 'text-[#EF4444] dark:text-rose-400' : ''}`}>
                      {formatCurrency(item.amount, sym, { accountingNegative: true })}
                    </td>
                  </tr>
                ))}

                <tr className="bg-slate-50/90 dark:bg-slate-900/70">
                  <td colSpan={2} className="py-2 px-5 text-xs font-bold text-[#2563EB] dark:text-blue-400">
                    B. Cash Flows from Investing Activities (IAS 7.34A)
                  </td>
                </tr>
                {cf.investingActivities.map((item, idx) => (
                  <tr key={`inv-${idx}`} className={item.isSubtotal ? 'bg-slate-50/60 dark:bg-slate-800/40 font-semibold text-[#0F172A] dark:text-white' : 'text-slate-700 dark:text-slate-300'}>
                    <td className={`py-2.5 pr-4 ${item.indent ? 'pl-8' : 'pl-5'}`}>{item.label}</td>
                    <td className={`py-2.5 px-5 text-right fin-num ${item.amount < 0 ? 'text-[#EF4444] dark:text-rose-400' : ''}`}>
                      {formatCurrency(item.amount, sym, { accountingNegative: true })}
                    </td>
                  </tr>
                ))}

                <tr className="bg-slate-50/90 dark:bg-slate-900/70">
                  <td colSpan={2} className="py-2 px-5 text-xs font-bold text-[#2563EB] dark:text-blue-400">
                    C. Cash Flows from Financing Activities (IAS 7.34A)
                  </td>
                </tr>
                {cf.financingActivities.map((item, idx) => (
                  <tr key={`fin-${idx}`} className={item.isSubtotal ? 'bg-slate-50/60 dark:bg-slate-800/40 font-semibold text-[#0F172A] dark:text-white' : 'text-slate-700 dark:text-slate-300'}>
                    <td className={`py-2.5 pr-4 ${item.indent ? 'pl-8' : 'pl-5'}`}>{item.label}</td>
                    <td className={`py-2.5 px-5 text-right fin-num ${item.amount < 0 ? 'text-[#EF4444] dark:text-rose-400' : ''}`}>
                      {formatCurrency(item.amount, sym, { accountingNegative: true })}
                    </td>
                  </tr>
                ))}

                {/* Reconciliation Summary */}
                <tr className="bg-slate-100/80 dark:bg-slate-800/70 font-semibold text-[#0F172A] dark:text-white">
                  <td className="py-2.5 px-5">Net Increase / (Decrease) in Cash and Cash Equivalents (A + B + C)</td>
                  <td className={`py-2.5 px-5 text-right fin-num ${cf.netChangeInCash >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                    {formatCurrency(cf.netChangeInCash, sym, { accountingNegative: true })}
                  </td>
                </tr>
                <tr className="text-slate-700 dark:text-slate-300">
                  <td className="py-2.5 px-5">
                    {cf.mode === 'comparative' ? 'Opening Cash and Cash Equivalents' : 'Implied Opening Cash and Cash Equivalents'}
                  </td>
                  <td className="py-2.5 px-5 text-right fin-num">
                    {formatCurrency(cf.openingCash, sym, { accountingNegative: true })}
                  </td>
                </tr>
                <tr className="bg-[#0F172A] text-white font-bold">
                  <td className="py-3 px-5">
                    Closing Cash and Cash Equivalents
                    {cf.reconcilesToBalanceSheet ? ' · Reconciled to Balance Sheet' : ` · Gap: ${formatCurrency(cf.reconciliationGap, sym)}`}
                  </td>
                  <td className="py-3 px-5 text-right fin-num">
                    {formatCurrency(cf.closingCash, sym, { accountingNegative: true })}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. FUND FLOW STATEMENT */}
      {activeTab === 'fund_flow' && (
        <div className="space-y-6">
          {/* Schedule of Changes in Working Capital */}
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Part I: Schedule of Changes in Working Capital
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tracks period-over-period movement across Current Assets and Current Liabilities
                </p>
              </div>
              <span className={`text-xs font-semibold fin-num ${ff.netChangeInWC >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                Net {ff.netChangeInWC >= 0 ? 'Increase' : 'Decrease'} in WC: {formatCurrency(Math.abs(ff.netChangeInWC), sym)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                    <th className="py-2.5 px-5">Working Capital Component</th>
                    <th className="py-2.5 px-4 text-right">Opening ({sym})</th>
                    <th className="py-2.5 px-4 text-right">Closing ({sym})</th>
                    <th className="py-2.5 px-4 text-right">Increase in WC</th>
                    <th className="py-2.5 px-4 text-right">Decrease in WC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {ff.workingCapitalSchedule.map((row, idx) => (
                    <tr key={idx} className="text-slate-700 dark:text-slate-300">
                      <td className="py-2.5 px-5">
                        <span className="font-medium text-[#0F172A] dark:text-slate-100">{row.item}</span>
                        <span className="ml-2 text-xs text-slate-400">{row.group}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right fin-num">{formatCurrency(row.opening, sym)}</td>
                      <td className="py-2.5 px-4 text-right fin-num">{formatCurrency(row.closing, sym)}</td>
                      <td className="py-2.5 px-4 text-right fin-num text-[#10B981]">
                        {row.increaseInWC > 0 ? formatCurrency(row.increaseInWC, sym) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right fin-num text-[#EF4444]">
                        {row.decreaseInWC > 0 ? formatCurrency(row.decreaseInWC, sym) : '—'}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 dark:bg-slate-800/60 font-semibold text-[#0F172A] dark:text-white">
                    <td className="py-2.5 px-5">Net Working Capital (Current Assets − Current Liabilities)</td>
                    <td className="py-2.5 px-4 text-right fin-num">{formatCurrency(ff.openingNWC, sym)}</td>
                    <td className="py-2.5 px-4 text-right fin-num">{formatCurrency(ff.closingNWC, sym)}</td>
                    <td className="py-2.5 px-4 text-right fin-num text-[#10B981]">
                      {ff.netChangeInWC > 0 ? formatCurrency(ff.netChangeInWC, sym) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right fin-num text-[#EF4444]">
                      {ff.netChangeInWC < 0 ? formatCurrency(Math.abs(ff.netChangeInWC), sym) : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Statement of Sources & Applications of Funds */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Part II-A: Sources of Funds
                </h3>
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {ff.sourcesOfFunds.map((s, idx) => (
                    <tr key={idx} className="text-slate-700 dark:text-slate-300">
                      <td className="py-2.5 px-5">{s.label}</td>
                      <td className="py-2.5 px-5 text-right fin-num font-medium">
                        {formatCurrency(s.amount, sym)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-[#0F172A] text-white font-bold">
                    <td className="py-3 px-5">Total Sources of Funds</td>
                    <td className="py-3 px-5 text-right fin-num">{formatCurrency(ff.totalSources, sym)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Part II-B: Applications of Funds
                </h3>
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {ff.applicationsOfFunds.map((a, idx) => (
                    <tr key={idx} className="text-slate-700 dark:text-slate-300">
                      <td className="py-2.5 px-5">{a.label}</td>
                      <td className="py-2.5 px-5 text-right fin-num font-medium">
                        {formatCurrency(a.amount, sym)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-[#0F172A] text-white font-bold">
                    <td className="py-3 px-5">Total Applications of Funds</td>
                    <td className="py-3 px-5 text-right fin-num">{formatCurrency(ff.totalApplications, sym)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
