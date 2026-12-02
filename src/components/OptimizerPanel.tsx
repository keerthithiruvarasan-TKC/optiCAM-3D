'use client';

import React from 'react';
import {
  ArrowRight,
  Check,
  RefreshCw,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import {
  EconomicsConfig,
  OptimizationResult,
  SetupSummary,
} from '@/lib/cam/types';
import { getCycleDisplayName } from '@/lib/cam/indomimProject';

interface OptimizerPanelProps {
  summary: SetupSummary;
  economics: EconomicsConfig;
  onUpdateEconomics: (e: EconomicsConfig) => void;
  optimizationResult: OptimizationResult | null;
  onRunOptimize: () => void;
  onApplyOptimizations: () => void;
  isOptimizing: boolean;
}

export function OptimizerPanel({
  summary,
  economics,
  onUpdateEconomics,
  optimizationResult,
  onRunOptimize,
  onApplyOptimizations,
  isOptimizing,
}: OptimizerPanelProps) {
  const fmtMoney = (inr: number) =>
    economics.currency === 'INR'
      ? `₹${inr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
      : `$${(inr / Math.max(1, economics.inrPerUsd)).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      {/* Shop Economics Config */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-200">
            Shop Cost Economics & Constraints
          </span>
          <span className="font-mono text-[10px] text-emerald-300">
            Current: {fmtMoney(summary.totalCostPerPartINR)}/pc
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
          <label className="text-slate-400">
            Machine Rate (₹/hr)
            <input
              type="number"
              step={100}
              min={300}
              value={economics.machineRateINRPerHr}
              onChange={(e) =>
                onUpdateEconomics({
                  ...economics,
                  machineRateINRPerHr: Math.max(100, Number(e.target.value)),
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            />
          </label>
          <label className="text-slate-400">
            Annual Volume (pcs)
            <input
              type="number"
              step={500}
              min={100}
              value={economics.annualVolume}
              onChange={(e) =>
                onUpdateEconomics({
                  ...economics,
                  annualVolume: Math.max(1, Number(e.target.value)),
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            />
          </label>
          <label className="text-slate-400">
            Safety Spindle Limit (%)
            <input
              type="number"
              min={50}
              max={95}
              value={economics.safetyMarginPct}
              onChange={(e) =>
                onUpdateEconomics({
                  ...economics,
                  safetyMarginPct: Math.min(95, Math.max(50, Number(e.target.value))),
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            />
          </label>
          <label className="text-slate-400">
            Min Tool Life (min)
            <input
              type="number"
              min={10}
              max={120}
              value={economics.minToolLifeMin}
              onChange={(e) =>
                onUpdateEconomics({
                  ...economics,
                  minToolLifeMin: Math.max(5, Number(e.target.value)),
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            />
          </label>
        </div>

        <button
          onClick={onRunOptimize}
          disabled={isOptimizing}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-cyan-500 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-110 disabled:opacity-60 transition"
        >
          {isOptimizing ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>
            {isOptimizing
              ? 'Running New-Age Cycle Optimization...'
              : 'Run Least-Cost New-Age Optimizer'}
          </span>
        </button>
      </div>

      {/* Optimization Results */}
      {optimizationResult ? (
        <div className="space-y-2.5">
          {/* Before vs After Summary */}
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <TrendingDown className="h-4 w-4" />
                Least-Cost Optimization Ready
              </span>
              <button
                onClick={onApplyOptimizations}
                className="flex items-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 transition"
              >
                <Check className="h-3.5 w-3.5" /> Apply All
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-[10px] tabular-nums">
              <div className="rounded-lg bg-slate-950/90 p-2 border border-slate-800">
                <div className="text-slate-400">Cycle Time / Part</div>
                <div className="flex items-center gap-1 mt-0.5">
                  <span className="text-slate-400 line-through">
                    {optimizationResult.baseline.effectivePartCycleTimeSec.toFixed(1)}s
                  </span>
                  <ArrowRight className="h-3 w-3 text-emerald-400" />
                  <span className="text-emerald-300 font-bold text-xs">
                    {optimizationResult.optimized.effectivePartCycleTimeSec.toFixed(1)}s
                  </span>
                </div>
                <div className="text-[9px] text-emerald-400">
                  Saved {optimizationResult.savings.cycleTimeSavedPct}% (
                  {optimizationResult.savings.cycleTimeSavedSec}s/pc)
                </div>
              </div>

              <div className="rounded-lg bg-slate-950/90 p-2 border border-slate-800">
                <div className="text-slate-400">Cost / Part</div>
                <div className="flex items-center gap-1 mt-0.5">
                  <span className="text-slate-400 line-through">
                    {fmtMoney(optimizationResult.baseline.totalCostPerPartINR)}
                  </span>
                  <ArrowRight className="h-3 w-3 text-emerald-400" />
                  <span className="text-emerald-300 font-bold text-xs">
                    {fmtMoney(optimizationResult.optimized.totalCostPerPartINR)}
                  </span>
                </div>
                <div className="text-[9px] text-emerald-400">
                  Saved {optimizationResult.savings.costSavedPct}% · Annual{' '}
                  {fmtMoney(optimizationResult.savings.annualSavingsINR)}
                </div>
              </div>
            </div>

            <ul className="space-y-1 text-[10px] text-emerald-100/90">
              {optimizationResult.insights.map((ins, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <span className="text-emerald-400 font-bold">•</span>
                  <span>{ins}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Per-Operation Recommendations */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
              Operation Upgrades ({optimizationResult.recommendations.length})
            </div>
            {optimizationResult.recommendations.map((rec) => (
              <div
                key={rec.areaId}
                className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[10px]"
              >
                <div className="flex items-center justify-between font-semibold text-slate-100">
                  <span className="truncate max-w-[190px]">{rec.areaName}</span>
                  <span className="font-mono text-emerald-300">
                    {fmtMoney(rec.previousCostINR)} → {fmtMoney(rec.optimizedCostINR)}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[9px] text-cyan-300">
                  {getCycleDisplayName(rec.previousCycle)} →{' '}
                  {getCycleDisplayName(rec.recommendedCycle)} | Vc {rec.recommendedParams.vc}, ae{' '}
                  {rec.recommendedParams.ae}, ap {rec.recommendedParams.ap}
                </div>
                <div className="mt-0.5 text-slate-400">{rec.rationale}</div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 p-4 text-center text-xs text-slate-400">
          Click <strong className="text-emerald-300">Run Least-Cost New-Age Optimizer</strong> to
          automatically upgrade conventional milling to Trochoidal HEM & High-Feed cycles, resolve
          17-4 PH H900 thermal overloads, and minimize total cost per part.
        </div>
      )}
    </div>
  );
}
