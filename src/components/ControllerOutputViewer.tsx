'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';
import { CONTROLLERS, generateControllerNcProgram, getControllerById } from '@/lib/cam/controllers';
import { getMaterialById } from '@/lib/cam/materials';
import { evaluateSetup } from '@/lib/cam/physicsEngine';
import {
  ClampingZone,
  ControllerFamily,
  EconomicsConfig,
  MachineSpec,
  MachiningArea,
  OperationSeq,
  StockDimensions,
  ToolDefinition,
} from '@/lib/cam/types';

interface ControllerOutputViewerProps {
  partNumber: string;
  partName: string;
  materialId: string;
  machine: MachineSpec;
  stock: StockDimensions;
  clampingZones: ClampingZone[];
  tools: ToolDefinition[];
  areas: MachiningArea[];
  economics: EconomicsConfig;
  activeOp: OperationSeq | 'ALL';
  onChangeController: (id: ControllerFamily) => void;
}

export function ControllerOutputViewer({
  partNumber,
  partName,
  materialId,
  machine,
  stock,
  clampingZones,
  tools,
  areas,
  economics,
  activeOp,
  onChangeController,
}: ControllerOutputViewerProps) {
  const activeControllerId = economics.controllerId ?? 'siemens_840d';
  const activeController = getControllerById(activeControllerId);
  const material = getMaterialById(materialId);
  const [viewMode, setViewMode] = useState<'nc' | 'setup_sheet'>('nc');
  const [copied, setCopied] = useState(false);

  // Benchmark all 6 controllers side-by-side so engineer sees look-ahead cycle time & cost impact!
  const controllerBenchmarks = useMemo(() => {
    return CONTROLLERS.map((ctrl) => {
      const sum = evaluateSetup(
        areas,
        tools,
        material,
        machine,
        { ...economics, controllerId: ctrl.id },
        activeOp,
        { stock, clampingZones }
      );
      return {
        ctrl,
        summary: sum,
      };
    });
  }, [areas, tools, material, machine, economics, activeOp, stock, clampingZones]);

  const activeBenchmark =
    controllerBenchmarks.find((b) => b.ctrl.id === activeControllerId) ??
    controllerBenchmarks[0];

  const ncCode = useMemo(() => {
    return generateControllerNcProgram({
      controllerId: activeControllerId,
      partNumber,
      material,
      machine,
      stock,
      clampingZones,
      summary: activeBenchmark.summary,
      tools,
    });
  }, [
    activeControllerId,
    partNumber,
    material,
    machine,
    stock,
    clampingZones,
    activeBenchmark.summary,
    tools,
  ]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const handleDownloadNc = () => {
    const blob = new Blob([ncCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${partNumber}_${activeOp}_${activeControllerId}.${activeController.fileExtension}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCsv = async () => {
    const res = await fetch('/api/cam/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format: 'csv',
        controllerId: activeControllerId,
        partNumber,
        materialId,
        machine,
        stock,
        clampingZones,
        tools,
        areas,
        economics,
        activeOp,
      }),
    });
    const data = await res.json();
    if (data.content) {
      const blob = new Blob([data.content], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${partNumber}_${activeOp}_ProcessSheet.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const fmtMoney = (inr: number) =>
    economics.currency === 'INR'
      ? `₹${inr.toFixed(2)}`
      : `$${(inr / Math.max(1, economics.inrPerUsd)).toFixed(3)}`;

  return (
    <div className="flex h-full w-full flex-col lg:flex-row gap-3 p-3 overflow-hidden bg-slate-950">
      {/* Left Column: Controller Selector & Benchmark Comparison */}
      <div className="flex w-full lg:w-[410px] shrink-0 flex-col gap-3 overflow-y-auto">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <Cpu className="h-4 w-4 text-cyan-400" />
            <span>CNC Controller Post-Processor Selection</span>
          </div>
          <p className="text-[11px] text-slate-400">
            Select your shop-floor CNC control to emit native canned cycles, HSM look-ahead smoothing codes, and exact cornering cycle times.
          </p>

          <div className="space-y-1.5">
            {controllerBenchmarks.map(({ ctrl, summary }) => {
              const selected = ctrl.id === activeControllerId;
              return (
                <button
                  key={ctrl.id}
                  onClick={() => onChangeController(ctrl.id)}
                  className={`w-full rounded-xl border p-2.5 text-left transition ${
                    selected
                      ? 'border-cyan-400 bg-cyan-500/15'
                      : 'border-slate-800 bg-slate-950/70 hover:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-100">{ctrl.name}</span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                      .{ctrl.fileExtension}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-emerald-300 truncate">
                    {ctrl.hsmSmoothingCode}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400">
                    <span>Cycle/Part: {summary.effectivePartCycleTimeSec.toFixed(1)}s</span>
                    <span className="text-slate-200 font-semibold">
                      Cost: {fmtMoney(summary.totalCostPerPartINR)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Supported Native Cycles Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
          <div className="text-xs font-bold text-slate-200">
            {activeController.vendor} Native Cycles Active
          </div>
          <p className="text-[11px] text-slate-400">{activeController.description}</p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {activeController.cannedCyclesSummary.map((cy) => (
              <span
                key={cy}
                className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-cyan-200"
              >
                {cy}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Right Column: Live NC Program & Engineering Setup Sheet Output */}
      <div className="flex flex-1 flex-col rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 p-1">
            <button
              onClick={() => setViewMode('nc')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
                viewMode === 'nc' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" /> Native NC Code (.{activeController.fileExtension})
            </button>
            <button
              onClick={() => setViewMode('setup_sheet')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
                viewMode === 'setup_sheet' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              <FileText className="h-3.5 w-3.5" /> Shop Setup & Clamping Sheet
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                void navigator.clipboard.writeText(ncCode);
                setCopied(true);
              }}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-cyan-400" /> Copy NC
                </>
              )}
            </button>
            <button
              onClick={handleDownloadNc}
              className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
            >
              <Download className="h-3.5 w-3.5" /> Download .{activeController.fileExtension}
            </button>
            <button
              onClick={() => void handleDownloadCsv()}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Process CSV
            </button>
          </div>
        </div>

        {viewMode === 'nc' ? (
          <div className="flex-1 overflow-auto bg-[#030814] p-4">
            <pre className="font-mono text-xs leading-relaxed text-cyan-100 whitespace-pre">
              {ncCode}
            </pre>
          </div>
        ) : (
          <div className="flex-1 overflow-auto p-5 space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3.5 font-mono">
              <div>
                <div className="text-[10px] text-slate-500">PART / REV</div>
                <div className="font-bold text-white">{partNumber}</div>
                <div className="text-[10px] text-slate-400 truncate">{partName}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">MATERIAL & BLANK</div>
                <div className="font-bold text-amber-300">{material.name}</div>
                <div className="text-[10px] text-slate-400">
                  {(stock.form ?? 'rectangular_block').replace(/_/g, ' ')} ({stock.lengthX}×
                  {stock.widthY}×{stock.thicknessZ})
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">MACHINE & CONTROL</div>
                <div className="font-bold text-cyan-300">{activeController.name}</div>
                <div className="text-[10px] text-slate-400">{machine.name}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">CYCLE & COST / PART</div>
                <div className="font-bold text-emerald-300">
                  {activeBenchmark.summary.effectivePartCycleTimeSec.toFixed(1)}s ·{' '}
                  {fmtMoney(activeBenchmark.summary.totalCostPerPartINR)}
                </div>
                <div className="text-[10px] text-slate-400">
                  {activeBenchmark.summary.partsPerHour.toFixed(1)} pcs/hr ({machine.spindleCount}×SP)
                </div>
              </div>
            </div>

            {/* Workholding / Clamping Verification Table */}
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
              <div className="mb-2 font-bold text-amber-300 uppercase text-[11px]">
                Clamping & Workholding Keep-Out Schedule ({clampingZones.length})
              </div>
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-1">Zone</th>
                    <th className="py-1">Type</th>
                    <th className="py-1">Center (X, Y)</th>
                    <th className="py-1">Span (W×L)</th>
                    <th className="py-1">Z Range</th>
                    <th className="py-1">Force / Rigidity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-200">
                  {clampingZones.map((cl) => (
                    <tr key={cl.id}>
                      <td className="py-1.5 font-sans font-semibold">{cl.name}</td>
                      <td className="py-1.5">{cl.clampType}</td>
                      <td className="py-1.5">
                        ({cl.x}, {cl.y})
                      </td>
                      <td className="py-1.5">
                        {cl.width}×{cl.length} (+{cl.keepOutMarginMm}mm)
                      </td>
                      <td className="py-1.5">
                        {cl.zTop} to {cl.zBottom}
                      </td>
                      <td className="py-1.5">
                        {cl.clampingForceKn} kN · {cl.rigidity}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Operation Schedule */}
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
              <div className="mb-2 font-bold text-cyan-300 uppercase text-[11px]">
                Controller Operation Routing ({activeBenchmark.summary.operations.length})
              </div>
              <table className="w-full text-left font-mono text-[11px] tabular-nums">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-1">OP</th>
                    <th className="py-1">Machining Area</th>
                    <th className="py-1">Controller Cycle</th>
                    <th className="py-1">Tool</th>
                    <th className="py-1">RPM / Feed</th>
                    <th className="py-1">kW / Nm</th>
                    <th className="py-1 text-right">Time / Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-200">
                  {activeBenchmark.summary.operations.map((op) => (
                    <tr key={op.areaId}>
                      <td className="py-1.5 text-cyan-400 font-bold">{op.opSeq}</td>
                      <td className="py-1.5 font-sans">{op.areaName}</td>
                      <td className="py-1.5 text-emerald-300">{op.controllerCycleCode}</td>
                      <td className="py-1.5 truncate max-w-[140px]">{op.toolName}</td>
                      <td className="py-1.5">
                        {op.rpm} / F{op.feedMmMin}
                      </td>
                      <td className="py-1.5">
                        {op.motorPowerKw}kW / {op.torqueNm}Nm
                      </td>
                      <td className="py-1.5 text-right">
                        {op.totalOpTimeSec.toFixed(1)}s · {fmtMoney(op.costTotalINR)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
