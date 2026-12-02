'use client';

import React from 'react';
import {
  Cpu,
  Download,
  RefreshCw,
  Settings2,
  Sparkles,
  Zap,
} from 'lucide-react';
import { MaterialSpec, MachineSpec, OperationSeq } from '@/lib/cam/types';
import { ALL_OP_SEQS } from '@/lib/cam/indomimProject';

interface HeaderBarProps {
  partNumber: string;
  partName: string;
  materialId: string;
  materials: MaterialSpec[];
  onChangeMaterial: (id: string) => void;
  machine: MachineSpec;
  onOpenMachineModal: () => void;
  activeOp: OperationSeq | 'ALL';
  onChangeOp: (op: OperationSeq | 'ALL') => void;
  currency: 'INR' | 'USD';
  onToggleCurrency: () => void;
  onRunOptimize: () => void;
  onOpenExport: () => void;
  isCalculating: boolean;
  isOptimizing: boolean;
  serverlessOk: boolean;
}

export function HeaderBar({
  partNumber,
  partName,
  materialId,
  materials,
  onChangeMaterial,
  machine,
  onOpenMachineModal,
  activeOp,
  onChangeOp,
  currency,
  onToggleCurrency,
  onRunOptimize,
  onOpenExport,
  isCalculating,
  isOptimizing,
  serverlessOk,
}: HeaderBarProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-4 py-2.5 backdrop-blur">
      {/* Brand & Project */}
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 shadow-lg shadow-cyan-500/20">
          <Cpu className="h-5 w-5 text-white" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold tracking-tight text-white">
              OptiCAM <span className="text-cyan-400">3D</span>
            </span>
            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300 border border-cyan-500/30">
              {partNumber}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                serverlessOk
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              }`}
              title="Vercel Serverless Node.js CAM Engine"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  serverlessOk ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              Vercel Serverless
            </span>
          </div>
          <p className="text-[11px] text-slate-400 truncate max-w-[260px] sm:max-w-[360px]">
            {partName}
          </p>
        </div>
      </div>

      {/* Operation Sequence Tabs */}
      <div className="flex items-center rounded-lg bg-slate-950 p-1 border border-slate-800">
        {ALL_OP_SEQS.map((op) => (
          <button
            key={op}
            onClick={() => onChangeOp(op)}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              activeOp === op
                ? 'bg-cyan-500 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            {op === 'ALL' ? 'FULL SETUP' : op}
          </button>
        ))}
      </div>

      {/* Controls: Material, Machine, Currency, Optimize, Export */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Material */}
        <div className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Mat:
          </span>
          <select
            value={materialId}
            onChange={(e) => onChangeMaterial(e.target.value)}
            className="bg-transparent text-xs font-semibold text-amber-300 focus:outline-none cursor-pointer"
          >
            {materials.map((m) => (
              <option key={m.id} value={m.id} className="bg-slate-900 text-slate-100">
                {m.name} ({m.hardnessHRC > 0 ? `${m.hardnessHRC} HRC` : `ISO ${m.isoGroup}`})
              </option>
            ))}
          </select>
        </div>

        {/* Machine selector */}
        <button
          onClick={onOpenMachineModal}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 hover:border-cyan-500/50 transition"
          title="Configure CNC Machine & Spindle Envelope"
        >
          <Settings2 className="h-3.5 w-3.5 text-cyan-400" />
          <span className="max-w-[175px] truncate font-medium">{machine.name}</span>
          <span className="rounded bg-slate-800 px-1 text-[10px] font-mono text-cyan-300">
            {machine.spindleCount}×SP
          </span>
        </button>

        {/* Currency */}
        <button
          onClick={onToggleCurrency}
          className="rounded-lg border border-slate-700/80 bg-slate-950 px-2 py-1 font-mono text-xs font-semibold text-slate-300 hover:border-slate-500 transition"
          title="Toggle Cost Currency (INR ₹ / USD $)"
        >
          {currency === 'INR' ? '₹ INR' : '$ USD'}
        </button>

        {/* Optimize CTA */}
        <button
          onClick={onRunOptimize}
          disabled={isOptimizing || isCalculating}
          className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-110 disabled:opacity-60 transition"
        >
          {isOptimizing ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>{isOptimizing ? 'Optimizing...' : 'Least-Cost Optimize'}</span>
        </button>

        {/* Export */}
        <button
          onClick={onOpenExport}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
        >
          <Download className="h-3.5 w-3.5 text-cyan-400" />
          <span className="hidden sm:inline">Export</span>
        </button>

        {isCalculating && (
          <Zap className="h-4 w-4 animate-pulse text-cyan-400" aria-label="Calculating" />
        )}
      </div>
    </header>
  );
}
