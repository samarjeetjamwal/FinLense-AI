import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CompanyMetadata,
  MarginalCostingBase,
  SensitivityInputs,
} from '../types/financial';
import { computeCVPSensitivity } from '../engine/financialEngine';
import { formatCurrency, formatPct } from '../engine/numberParser';

interface MarginalCostingViewProps {
  base: MarginalCostingBase;
  metadata: CompanyMetadata;
  onUpdateMetadata: (meta: CompanyMetadata) => void;
}

export function MarginalCostingView({
  base,
  metadata,
  onUpdateMetadata,
}: MarginalCostingViewProps) {
  const sym = metadata.currencySymbol;
  const [priceDelta, setPriceDelta] = useState(0);
  const [varCostDelta, setVarCostDelta] = useState(0);
  const [fixedCostDelta, setFixedCostDelta] = useState(0);
  const [volumeDelta, setVolumeDelta] = useState(0);

  const inputs: SensitivityInputs = useMemo(
    () => ({
      sellingPriceDeltaPct: priceDelta,
      variableCostDeltaPct: varCostDelta,
      fixedCostDeltaPct: fixedCostDelta,
      salesVolumeDeltaPct: volumeDelta,
      targetProfit: metadata.targetProfit,
      unitPrice: metadata.unitPrice,
    }),
    [priceDelta, varCostDelta, fixedCostDelta, volumeDelta, metadata.targetProfit, metadata.unitPrice]
  );

  const simResult = useMemo(() => computeCVPSensitivity(base, inputs), [base, inputs]);
  const sim = simResult.simulated;
  const isSimulated =
    priceDelta !== 0 || varCostDelta !== 0 || fixedCostDelta !== 0 || volumeDelta !== 0;

  const bepVolumePct =
    sim.breakEvenSales !== null && sim.sales > 0
      ? Math.round((sim.breakEvenSales / sim.sales) * 100)
      : null;

  const resetSliders = () => {
    setPriceDelta(0);
    setVarCostDelta(0);
    setFixedCostDelta(0);
    setVolumeDelta(0);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F172A] dark:text-white">
            Marginal Costing & Cost-Volume-Profit (CVP) Analysis
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Derived dynamically from classified Variable, Semi-Variable, and Fixed costs with live What-If simulation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="cvp-target-profit" className="text-slate-600 dark:text-slate-400 whitespace-nowrap">
              Target Profit ({sym})
            </label>
            <input
              id="cvp-target-profit"
              type="number"
              min={0}
              step="any"
              value={metadata.targetProfit}
              onChange={(e) =>
                onUpdateMetadata({ ...metadata, targetProfit: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs fin-num text-[#0F172A] dark:text-slate-100"
            />
          </div>
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="cvp-unit-price" className="text-slate-600 dark:text-slate-400 whitespace-nowrap">
              Unit Price ({sym})
            </label>
            <input
              id="cvp-unit-price"
              type="number"
              min={0}
              step="any"
              value={metadata.unitPrice}
              onChange={(e) =>
                onUpdateMetadata({ ...metadata, unitPrice: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs fin-num text-[#0F172A] dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Core CVP KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Profit-Volume (P/V) Ratio</p>
          <p className="mt-1 text-2xl font-bold fin-num text-[#2563EB] dark:text-blue-400">
            {formatPct(sim.pvRatioPct)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 fin-num">
            {isSimulated && simResult.pvRatioDelta !== null
              ? `vs Base ${formatPct(base.pvRatioPct)} (${simResult.pvRatioDelta >= 0 ? '+' : ''}${simResult.pvRatioDelta.toFixed(1)} pp)`
              : 'Contribution ÷ Sales'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Break-Even Point (B.E.P.)</p>
          <p className="mt-1 text-2xl font-bold fin-num text-[#0F172A] dark:text-white">
            {formatCurrency(sim.breakEvenSales, sym)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 fin-num">
            {sim.breakEvenUnits !== null
              ? `${sim.breakEvenUnits.toLocaleString()} units @ ${sym}${Math.round(metadata.unitPrice * (1 + priceDelta / 100))}/unit`
              : 'Enter Unit Price for B.E.P. in units'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Margin of Safety (MoS)</p>
          <p
            className={`mt-1 text-2xl font-bold fin-num ${
              (sim.marginOfSafetyValue ?? 0) >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
            }`}
          >
            {formatPct(sim.marginOfSafetyPct)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 fin-num">
            {formatCurrency(sim.marginOfSafetyValue, sym)} cushion above B.E.P.
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Sales for Target Profit ({formatCurrency(metadata.targetProfit, sym, { compact: true })})
          </p>
          <p className="mt-1 text-2xl font-bold fin-num text-[#0F172A] dark:text-white">
            {formatCurrency(sim.salesForTargetProfit, sym)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 fin-num">
            {sim.unitsForTargetProfit !== null
              ? `${sim.unitsForTargetProfit.toLocaleString()} units required`
              : '(Fixed Cost + Target) ÷ P/V Ratio'}
          </p>
        </div>
      </div>

      {/* Interactive What-If Simulator + Live CVP Break-Even Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* What-If Sliders */}
        <div className="xl:col-span-5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  What-If Sensitivity Simulator
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Stress-test pricing, cost inflation, and volume scenarios live
                </p>
              </div>
              <button
                type="button"
                onClick={resetSliders}
                disabled={!isSimulated}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="slider-price" className="font-medium text-slate-700 dark:text-slate-300">
                    Selling Price Change
                  </label>
                  <span className={`fin-num font-semibold ${priceDelta > 0 ? 'text-[#10B981]' : priceDelta < 0 ? 'text-[#EF4444]' : 'text-slate-500'}`}>
                    {priceDelta > 0 ? `+${priceDelta}%` : `${priceDelta}%`}
                  </span>
                </div>
                <input
                  id="slider-price"
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={priceDelta}
                  onChange={(e) => setPriceDelta(Number(e.target.value))}
                  className="w-full fin-slider"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="slider-var" className="font-medium text-slate-700 dark:text-slate-300">
                    Variable Cost Change
                  </label>
                  <span className={`fin-num font-semibold ${varCostDelta < 0 ? 'text-[#10B981]' : varCostDelta > 0 ? 'text-[#EF4444]' : 'text-slate-500'}`}>
                    {varCostDelta > 0 ? `+${varCostDelta}%` : `${varCostDelta}%`}
                  </span>
                </div>
                <input
                  id="slider-var"
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={varCostDelta}
                  onChange={(e) => setVarCostDelta(Number(e.target.value))}
                  className="w-full fin-slider"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="slider-fixed" className="font-medium text-slate-700 dark:text-slate-300">
                    Fixed Cost Change
                  </label>
                  <span className={`fin-num font-semibold ${fixedCostDelta < 0 ? 'text-[#10B981]' : fixedCostDelta > 0 ? 'text-[#EF4444]' : 'text-slate-500'}`}>
                    {fixedCostDelta > 0 ? `+${fixedCostDelta}%` : `${fixedCostDelta}%`}
                  </span>
                </div>
                <input
                  id="slider-fixed"
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={fixedCostDelta}
                  onChange={(e) => setFixedCostDelta(Number(e.target.value))}
                  className="w-full fin-slider"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="slider-vol" className="font-medium text-slate-700 dark:text-slate-300">
                    Sales Volume Change
                  </label>
                  <span className={`fin-num font-semibold ${volumeDelta > 0 ? 'text-[#10B981]' : volumeDelta < 0 ? 'text-[#EF4444]' : 'text-slate-500'}`}>
                    {volumeDelta > 0 ? `+${volumeDelta}%` : `${volumeDelta}%`}
                  </span>
                </div>
                <input
                  id="slider-vol"
                  type="range"
                  min={-50}
                  max={50}
                  step={1}
                  value={volumeDelta}
                  onChange={(e) => setVolumeDelta(Number(e.target.value))}
                  className="w-full fin-slider"
                />
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Simulated Profit Impact (EBT)</p>
              <p className={`text-lg font-bold fin-num ${sim.profit >= 0 ? 'text-[#0F172A] dark:text-white' : 'text-[#EF4444]'}`}>
                {formatCurrency(sim.profit, sym)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500 dark:text-slate-400">Delta vs Baseline</p>
              <p
                className={`text-sm font-bold fin-num ${
                  simResult.profitDelta > 0
                    ? 'text-[#10B981]'
                    : simResult.profitDelta < 0
                      ? 'text-[#EF4444]'
                      : 'text-slate-500'
                }`}
              >
                {simResult.profitDelta >= 0 ? '+' : ''}
                {formatCurrency(simResult.profitDelta, sym)}
              </p>
            </div>
          </div>
        </div>

        {/* Live CVP Break-Even Line Chart */}
        <div className="xl:col-span-7 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                Live CVP Break-Even Chart
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Revenue vs Total Cost & Fixed Cost across 0%–150% operating activity
              </p>
            </div>
            {bepVolumePct !== null && (
              <span className="text-xs font-semibold fin-num text-[#2563EB] dark:text-blue-400">
                Break-Even at {bepVolumePct}% of current volume
              </span>
            )}
          </div>

          <div className="h-72 w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={simResult.chartData} margin={{ top: 10, right: 20, left: 12, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.45} />
                <XAxis
                  dataKey="salesLabel"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatCurrency(Number(v), sym, { compact: true })}
                />
                <Tooltip
                  formatter={(v: unknown) => formatCurrency(Number(v), sym)}
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                {sim.breakEvenSales !== null && (
                  <ReferenceLine
                    y={sim.breakEvenSales}
                    stroke="#10B981"
                    strokeDasharray="4 4"
                    label={{
                      value: `B.E.P. ${formatCurrency(sim.breakEvenSales, sym, { compact: true })}`,
                      position: 'insideTopRight',
                      fill: '#10B981',
                      fontSize: 11,
                    }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="revenue"
                  name="Total Revenue"
                  stroke="#2563EB"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="totalCost"
                  name="Total Cost (Fixed + Variable)"
                  stroke="#EF4444"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="fixedCost"
                  name="Fixed Cost"
                  stroke="#F59E0B"
                  strokeWidth={1.75}
                  strokeDasharray="5 5"
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Marginal Cost Statement Table */}
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
            Marginal Cost Statement (Baseline vs Simulated)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5">Component</th>
                <th className="py-2.5 px-5 text-right">Baseline ({sym})</th>
                <th className="py-2.5 px-5 text-right">Simulated ({sym})</th>
                <th className="py-2.5 px-5 text-right">% of Simulated Sales</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              <tr className="font-semibold text-[#0F172A] dark:text-white">
                <td className="py-2.5 px-5">Total Revenue (Sales)</td>
                <td className="py-2.5 px-5 text-right fin-num">{formatCurrency(base.sales, sym)}</td>
                <td className="py-2.5 px-5 text-right fin-num">{formatCurrency(sim.sales, sym)}</td>
                <td className="py-2.5 px-5 text-right fin-num text-xs text-slate-500">100.0%</td>
              </tr>
              <tr className="text-slate-700 dark:text-slate-300">
                <td className="py-2.5 px-8">Less: Total Variable Costs</td>
                <td className="py-2.5 px-5 text-right fin-num">{formatCurrency(-base.variableCosts, sym, { accountingNegative: true })}</td>
                <td className="py-2.5 px-5 text-right fin-num">{formatCurrency(-sim.variableCosts, sym, { accountingNegative: true })}</td>
                <td className="py-2.5 px-5 text-right fin-num text-xs text-slate-500">
                  {sim.sales > 0 ? formatPct((sim.variableCosts / sim.sales) * 100) : 'N/A'}
                </td>
              </tr>
              <tr className="bg-slate-50/70 dark:bg-slate-800/40 font-semibold text-[#2563EB] dark:text-blue-400">
                <td className="py-2.5 px-5">Contribution Margin</td>
                <td className="py-2.5 px-5 text-right fin-num">{formatCurrency(base.contributionMargin, sym)}</td>
                <td className="py-2.5 px-5 text-right fin-num">{formatCurrency(sim.contributionMargin, sym)}</td>
                <td className="py-2.5 px-5 text-right fin-num text-xs">{formatPct(sim.pvRatioPct)}</td>
              </tr>
              <tr className="text-slate-700 dark:text-slate-300">
                <td className="py-2.5 px-8">Less: Total Fixed Costs (incl. D&A & Interest)</td>
                <td className="py-2.5 px-5 text-right fin-num">{formatCurrency(-base.fixedCosts, sym, { accountingNegative: true })}</td>
                <td className="py-2.5 px-5 text-right fin-num">{formatCurrency(-sim.fixedCosts, sym, { accountingNegative: true })}</td>
                <td className="py-2.5 px-5 text-right fin-num text-xs text-slate-500">
                  {sim.sales > 0 ? formatPct((sim.fixedCosts / sim.sales) * 100) : 'N/A'}
                </td>
              </tr>
              <tr className="bg-[#0F172A] text-white font-bold">
                <td className="py-3 px-5">Pre-Tax Profit (EBT)</td>
                <td className="py-3 px-5 text-right fin-num">{formatCurrency(base.profit, sym, { accountingNegative: true })}</td>
                <td className="py-3 px-5 text-right fin-num">{formatCurrency(sim.profit, sym, { accountingNegative: true })}</td>
                <td className="py-3 px-5 text-right fin-num text-xs text-slate-300">
                  {sim.sales > 0 ? formatPct((sim.profit / sim.sales) * 100) : 'N/A'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
