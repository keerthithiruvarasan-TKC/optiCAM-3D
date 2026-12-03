'use client';

import React from 'react';
import { Clock, Cpu } from 'lucide-react';
import { MachineSpec, SetupSummary } from '@/lib/cam/types';
import { getCycleDisplayName } from '@/lib/cam/universalProject';

interface CycleTimePanelProps {
  summary: SetupSummary;
  machine: MachineSpec;
  currency: 'INR' | 'USD';
  inrPerUsd: number;
  selectedAreaId: string | null;
  onSelectArea: (id: string) => void;
}

export function CycleTimePanel({
  summary,
  machine,
  currency,
  inrPerUsd,
  selectedAreaId,
  onSelectArea,
}: CycleTimePanelProps) {
  const total = Math.max(0.1, summary.totalMachineCycleTimeSec);
  const slices = [
    { label: 'Cutting', sec: summary.cuttingTimeSec, color: 'bg-cyan-400' },
    { label: 'Ramp/Helix', sec: summary.rampTimeSec, color: 'bg-amber-400' },
    { label: 'Link/Rapid', sec: summary.linkTimeSec + summary.rapidTimeSec, color: 'bg-violet-400' },
    { label: `ATC (${summary.atcCount}×)`, sec: summary.atcTimeSec, color: 'bg-emerald-400' },
    { label: 'Index+Load', sec: summary.indexTimeSec + summary.loadUnloadTimeSec, color: 'bg-slate-500' },
  ];

  const fmtMoney = (inr: number) =>
    currency === 'INR'
      ? `₹${inr.toFixed(2)}`
      : `$${(inr / Math.max(1, inrPerUsd)).toFixed(3)}`;

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      {/* Stacked Time Breakdown */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <Clock className="h-3.5 w-3.5 text-cyan-400" />
            <span>Total Cycle Time Breakdown</span>
          </span>
          <span className="font-mono text-xs font-bold text-cyan-300 tabular-nums">
            {summary.totalMachineCycleTimeSec.toFixed(1)}s mach
          </span>
        </div>

        <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-950">
          {slices.map((s) => (
            <div
              key={s.label}
              className={`${s.color} h-full transition-all`}
              style={{ width: `${(s.sec / total) * 100}%` }}
              title={`${s.label}: ${s.sec.toFixed(1)}s`}
            />
          ))}
        </div>

        <div className="grid grid-cols-5 gap-1 font-mono text-[9px] tabular-nums">
          {slices.map((s) => (
            <div key={s.label} className="rounded bg-slate-950 px-1.5 py-1 border border-slate-800/80">
              <div className="flex items-center gap-1 text-slate-400 truncate">
                <span className={`h-1.5 w-1.5 rounded-full ${s.color}`} />
                {s.label}
              </div>
              <div className="font-bold text-slate-100">{s.sec.toFixed(1)}s</div>
            </div>
          ))}
        </div>

        {/* Twin Spindle Throughput Box */}
        <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-2 font-mono text-[10px] tabular-nums">
          <div>
            <div className="text-slate-400 flex items-center gap-1">
              <Cpu className="h-3 w-3 text-cyan-400" />
              Per Part ({machine.spindleCount}×SP)
            </div>
            <div className="text-sm font-bold text-cyan-300">
              {summary.effectivePartCycleTimeSec.toFixed(1)}s
            </div>
          </div>
          <div>
            <div className="text-slate-400">Throughput</div>
            <div className="text-sm font-bold text-emerald-300">
              {summary.partsPerHour.toFixed(1)} pcs/hr
            </div>
          </div>
          <div>
            <div className="text-slate-400">8h Shift (88% OEE)</div>
            <div className="text-sm font-bold text-slate-100">
              {summary.partsPer8HrShift} pcs
            </div>
          </div>
        </div>
      </div>

      {/* Operation Sequence Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 flex-1 overflow-hidden flex flex-col">
        <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
          <span>Operation Sequence ({summary.operations.length})</span>
          <span>Machine + Tool Cost / Part</span>
        </div>

        <div className="overflow-y-auto flex-1">
          <table className="w-full text-left font-mono text-[10px] tabular-nums">
            <thead className="sticky top-0 bg-slate-900 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-1 pr-2">Feature</th>
                <th className="py-1 pr-2">Time</th>
                <th className="py-1 pr-2">kW / Nm</th>
                <th className="py-1 text-right">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {summary.operations.map((op) => {
                const isSel = op.areaId === selectedAreaId;
                return (
                  <tr
                    key={op.areaId}
                    onClick={() => onSelectArea(op.areaId)}
                    className={`cursor-pointer transition ${
                      isSel ? 'bg-cyan-500/10' : 'hover:bg-slate-800/50'
                    }`}
                  >
                    <td className="py-1.5 pr-2">
                      <div className="font-sans text-[11px] font-semibold text-slate-200 truncate max-w-[140px]">
                        {op.areaName}
                      </div>
                      <div className="text-[9px] text-slate-500 truncate max-w-[140px]">
                        {getCycleDisplayName(op.cycle)} · {op.toolName}
                      </div>
                    </td>
                    <td className="py-1.5 pr-2 text-cyan-300 font-semibold">
                      {op.totalOpTimeSec.toFixed(1)}s
                    </td>
                    <td className="py-1.5 pr-2">
                      <span
                        className={
                          op.status === 'overload'
                            ? 'text-rose-400 font-bold'
                            : op.status === 'warning'
                              ? 'text-amber-300'
                              : 'text-slate-300'
                        }
                      >
                        {op.motorPowerKw.toFixed(1)} / {op.torqueNm.toFixed(0)}
                      </span>
                    </td>
                    <td className="py-1.5 text-right text-emerald-300 font-semibold">
                      {fmtMoney(op.costTotalINR)}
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
