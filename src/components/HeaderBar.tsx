'use client';

import React from 'react';
import {
  Bot,
  Code2,
  Cpu,
  Download,
  FolderPlus,
  LayoutGrid,
  RefreshCw,
  Settings2,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  AiUserSession,
  MachineSpec,
  MaterialSpec,
  OperationSeq,
} from '@/lib/cam/types';

export type WorkspaceMainView = 'studio' | 'tools' | 'controller' | 'ai';

interface HeaderBarProps {
  partNumber: string;
  partName: string;
  activeView: WorkspaceMainView;
  onChangeView: (view: WorkspaceMainView) => void;
  onOpenComponentWizard: () => void;
  availableOps: (OperationSeq | 'ALL')[];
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
  aiSession: AiUserSession;
  isCalculating: boolean;
  isOptimizing: boolean;
  serverlessOk: boolean;
}

export function HeaderBar({
  partNumber,
  partName,
  activeView,
  onChangeView,
  onOpenComponentWizard,
  availableOps,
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
  aiSession,
  isCalculating,
  isOptimizing,
  serverlessOk,
}: HeaderBarProps) {
  return (
    <header className="flex flex-col border-b border-slate-800 bg-slate-900/95 backdrop-blur">
      {/* Row 1: Brand, Component Upload, Workspace View Tabs, Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
        {/* Brand & Active Component */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 shadow-lg shadow-cyan-500/20">
            <Cpu className="h-4 w-4 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold tracking-tight text-white">
                OptiCAM <span className="text-cyan-400">3D</span>
              </span>
              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300 border border-cyan-500/30">
                {partNumber}
              </span>
              <span
                className={`hidden sm:inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-medium ${
                  serverlessOk
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    serverlessOk ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                Universal CAM
              </span>
            </div>
            <p className="text-[10px] text-slate-400 truncate max-w-[220px]">
              {partName}
            </p>
          </div>

          <button
            onClick={onOpenComponentWizard}
            className="ml-1 flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-bold text-cyan-300 hover:bg-cyan-500/25 transition"
            title="Upload any 3D Component (.STEP, .STL, .OBJ) or Drawing & set Blank Form + Clamping Zones"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>Upload Component</span>
          </button>
        </div>

        {/* Main Workspace View Switcher */}
        <div className="flex items-center rounded-xl border border-slate-800 bg-slate-950 p-1 gap-0.5">
          <button
            onClick={() => onChangeView('studio')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              activeView === 'studio'
                ? 'bg-cyan-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> 3D CAM Studio
          </button>
          <button
            onClick={() => onChangeView('tools')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              activeView === 'tools'
                ? 'bg-cyan-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" /> Tool List & Viewer
          </button>
          <button
            onClick={() => onChangeView('controller')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              activeView === 'controller'
                ? 'bg-cyan-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" /> Controller NC Output
          </button>
          <button
            onClick={() => onChangeView('ai')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              activeView === 'ai'
                ? 'bg-gradient-to-r from-violet-500 to-cyan-500 text-slate-950 shadow'
                : 'text-violet-300 hover:bg-violet-500/15'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>Gemini AI</span>
            <span className="rounded bg-slate-900/60 px-1 text-[9px] font-mono text-white">
              {aiSession.tier === 'pro_subscription' ? 'PRO' : 'FREE'}
            </span>
          </button>
        </div>

        {/* Right Primary Actions */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={onToggleCurrency}
            className="rounded-lg border border-slate-700/80 bg-slate-950 px-2 py-1 font-mono text-xs font-semibold text-slate-300 hover:border-slate-500 transition"
          >
            {currency === 'INR' ? '₹ INR' : '$ USD'}
          </button>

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

          <button
            onClick={onOpenExport}
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
          >
            <Download className="h-3.5 w-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Export</span>
          </button>

          {isCalculating && <Zap className="h-4 w-4 animate-pulse text-cyan-400" />}
        </div>
      </div>

      {/* Row 2: Active Operation Tabs, Material & Machine Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-slate-950/70 px-4 py-1.5">
        <div className="flex items-center gap-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
            Setup:
          </span>
          {availableOps.map((op) => (
            <button
              key={op}
              onClick={() => onChangeOp(op)}
              className={`rounded px-2 py-0.5 text-[11px] font-semibold transition ${
                activeOp === op
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {op === 'ALL' ? 'FULL SETUP' : op}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5">
            <span className="text-[10px] font-semibold uppercase text-slate-400">
              Material:
            </span>
            <select
              value={materialId}
              onChange={(e) => onChangeMaterial(e.target.value)}
              className="bg-transparent text-[11px] font-semibold text-amber-300 focus:outline-none cursor-pointer"
            >
              {materials.map((m) => (
                <option key={m.id} value={m.id} className="bg-slate-900 text-slate-100">
                  {m.name} ({m.hardnessHRC > 0 ? `${m.hardnessHRC} HRC` : `ISO ${m.isoGroup}`})
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={onOpenMachineModal}
            className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200 hover:border-cyan-500/50 transition"
          >
            <Settings2 className="h-3 w-3 text-cyan-400" />
            <span className="max-w-[200px] truncate font-medium">{machine.name}</span>
            <span className="rounded bg-slate-800 px-1 text-[9px] font-mono text-cyan-300">
              {machine.spindleCount}×SP
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
