'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  DollarSign,
  Flame,
  Gauge,
  Layers,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { AreaPanel } from '@/components/AreaPanel';
import { CamViewport3D } from '@/components/CamViewport3D';
import { CycleTimePanel } from '@/components/CycleTimePanel';
import { ExportModal } from '@/components/ExportModal';
import { HeaderBar } from '@/components/HeaderBar';
import { MachineModal } from '@/components/MachineModal';
import { OptimizerPanel } from '@/components/OptimizerPanel';
import { TelemetryPanel } from '@/components/TelemetryPanel';
import { ToolPanel } from '@/components/ToolPanel';
import { createInitialIndomimProject } from '@/lib/cam/indomimProject';
import { MACHINE_PRESETS } from '@/lib/cam/machines';
import { getMaterialById, MATERIALS } from '@/lib/cam/materials';
import { evaluateSetup } from '@/lib/cam/physicsEngine';
import {
  MachiningArea,
  OperationSeq,
  OptimizationResult,
  ProjectState,
  SetupSummary,
  ToolDefinition,
} from '@/lib/cam/types';
import { OcctParsedMesh } from '@/lib/client/occtLoader';

export default function OptiCamWorkspacePage() {
  // Initialize immediately with SSR-safe defaults, then sync with Vercel serverless API
  const [project, setProject] = useState<ProjectState>(() =>
    createInitialIndomimProject()
  );
  const [activeOp, setActiveOp] = useState<OperationSeq | 'ALL'>('OP30');
  const [leftTab, setLeftTab] = useState<'tools' | 'areas'>('areas');
  const [rightTab, setRightTab] = useState<'telemetry' | 'cycle' | 'optimize'>('telemetry');

  const [selectedAreaId, setSelectedAreaId] = useState<string | null>('op30-a1');
  const [selectedToolId, setSelectedToolId] = useState<string>('op30-t1');
  const [stepMeshes, setStepMeshes] = useState<Record<string, OcctParsedMesh>>({});

  const [summary, setSummary] = useState<SetupSummary>(() => {
    const p = createInitialIndomimProject();
    return evaluateSetup(
      p.areas,
      p.tools,
      getMaterialById(p.materialId),
      p.machine,
      p.economics,
      'OP30'
    );
  });

  const [optimizationResult, setOptimizationResult] =
    useState<OptimizationResult | null>(null);
  const [isCalculating, setIsCalculating] = useState(false);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [serverlessOk, setServerlessOk] = useState(true);
  const [drawMode, setDrawMode] = useState(false);

  const [machineModalOpen, setMachineModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // Check Vercel serverless health on mount
  useEffect(() => {
    fetch('/api/health')
      .then((r) => setServerlessOk(r.ok))
      .catch(() => setServerlessOk(false));
  }, []);

  // Recalculate via Vercel Serverless Function /api/cam/calculate whenever project or activeOp changes
  const recalculateOnServer = useCallback(
    async (nextProject: ProjectState, nextOp: OperationSeq | 'ALL') => {
      setIsCalculating(true);
      try {
        const res = await fetch('/api/cam/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            materialId: nextProject.materialId,
            machine: nextProject.machine,
            tools: nextProject.tools,
            areas: nextProject.areas,
            economics: nextProject.economics,
            activeOp: nextOp,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setSummary(data.summary);
          setServerlessOk(true);
        }
      } catch {
        // Fallback locally if offline
        setSummary(
          evaluateSetup(
            nextProject.areas,
            nextProject.tools,
            getMaterialById(nextProject.materialId),
            nextProject.machine,
            nextProject.economics,
            nextOp
          )
        );
      } finally {
        setIsCalculating(false);
      }
    },
    []
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void recalculateOnServer(project, activeOp);
    }, 120);
    return () => clearTimeout(timer);
  }, [project, activeOp, recalculateOnServer]);

  const handleChangeOp = (op: OperationSeq | 'ALL') => {
    setActiveOp(op);
    setOptimizationResult(null);
    const firstArea = project.areas.find((a) => op === 'ALL' || a.opSeq === op);
    if (firstArea) {
      setSelectedAreaId(firstArea.id);
      setSelectedToolId(firstArea.assignedToolId);
    }
  };

  const handleSelectArea = (areaId: string) => {
    setSelectedAreaId(areaId);
    const found = project.areas.find((a) => a.id === areaId);
    if (found) setSelectedToolId(found.assignedToolId);
  };

  const handleImportTool = (tool: ToolDefinition, mesh?: OcctParsedMesh | null) => {
    if (mesh) {
      setStepMeshes((prev) => ({ ...prev, [tool.id]: mesh }));
    }
    setProject((prev) => ({
      ...prev,
      tools: [tool, ...prev.tools],
    }));
    setSelectedToolId(tool.id);
  };

  const handleUpdateTool = (updated: ToolDefinition) => {
    setProject((prev) => ({
      ...prev,
      tools: prev.tools.map((t) => (t.id === updated.id ? updated : t)),
    }));
  };

  const handleUpdateArea = (updated: MachiningArea) => {
    setOptimizationResult(null);
    setProject((prev) => ({
      ...prev,
      areas: prev.areas.map((a) => (a.id === updated.id ? updated : a)),
    }));
  };

  const handleAddArea = (rect?: {
    x: number;
    y: number;
    width: number;
    length: number;
  }) => {
    const targetOp: OperationSeq = activeOp === 'ALL' ? 'OP30' : activeOp;
    const defaultTool =
      project.tools.find((t) => t.id === selectedToolId) ??
      project.tools.find((t) => t.opSeq === targetOp) ??
      project.tools[0];
    const material = getMaterialById(project.materialId);
    const cycle =
      defaultTool.category === 'high_feed'
        ? 'high_feed'
        : defaultTool.category === 'drill'
          ? 'peck_drill'
          : 'trochoidal_hem';

    const newArea: MachiningArea = {
      id: `area-${Date.now().toString(36)}`,
      opSeq: targetOp,
      name: rect
        ? `${targetOp} Drawn Pocket (${rect.width}×${rect.length})`
        : `${targetOp} Custom Pocket`,
      featureType: 'pocket',
      shape: 'rectangle',
      x: rect?.x ?? 0,
      y: rect?.y ?? 0,
      width: rect?.width ?? 36,
      length: rect?.length ?? 24,
      zTop: 0,
      zBottom: -3.5,
      cornerRadiusMm: 4,
      targetRaUm: 1.2,
      toleranceMm: 0.03,
      assignedToolId: defaultTool.id,
      cycle,
      params: {
        vc: material.recommendedVc[cycle],
        fz: material.defaultHm[cycle],
        ae: Number((defaultTool.diameterMm * 0.12).toFixed(2)),
        ap: 3.5,
        coolantPressureBar: 40,
      },
      enabled: true,
    };

    setProject((prev) => ({
      ...prev,
      areas: [...prev.areas, newArea],
    }));
    setSelectedAreaId(newArea.id);
    setLeftTab('areas');
    setDrawMode(false);
  };

  const handleDuplicateArea = (area: MachiningArea) => {
    const copy: MachiningArea = {
      ...area,
      id: `area-${Date.now().toString(36)}`,
      name: `${area.name} (Copy)`,
    };
    setProject((prev) => ({
      ...prev,
      areas: [...prev.areas, copy],
    }));
    setSelectedAreaId(copy.id);
  };

  const handleDeleteArea = (id: string) => {
    setProject((prev) => ({
      ...prev,
      areas: prev.areas.filter((a) => a.id !== id),
    }));
  };

  const handleRunOptimize = async () => {
    setIsOptimizing(true);
    setRightTab('optimize');
    try {
      const res = await fetch('/api/cam/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          materialId: project.materialId,
          machine: project.machine,
          tools: project.tools,
          areas: project.areas,
          economics: project.economics,
          activeOp,
        }),
      });
      if (res.ok) {
        const data: OptimizationResult = await res.json();
        setOptimizationResult(data);
      }
    } finally {
      setIsOptimizing(false);
    }
  };

  const handleApplyOptimizations = () => {
    if (!optimizationResult) return;
    setProject((prev) => ({
      ...prev,
      tools: prev.tools.map((t) => ({
        ...t,
        overrideRpm: undefined,
        overrideFeed: undefined,
      })),
      areas: optimizationResult.optimizedAreas,
    }));
    setSummary(optimizationResult.optimized);
    setOptimizationResult(null);
  };

  const activeMaterial = getMaterialById(project.materialId);
  const currency = project.economics.currency;
  const costVal =
    currency === 'INR'
      ? `₹${summary.totalCostPerPartINR.toFixed(2)}`
      : `$${summary.totalCostPerPartUSD.toFixed(3)}`;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <HeaderBar
        partNumber={project.partNumber}
        partName={project.partName}
        materialId={project.materialId}
        materials={MATERIALS}
        onChangeMaterial={(id) =>
          setProject((prev) => ({ ...prev, materialId: id }))
        }
        machine={project.machine}
        onOpenMachineModal={() => setMachineModalOpen(true)}
        activeOp={activeOp}
        onChangeOp={handleChangeOp}
        currency={currency}
        onToggleCurrency={() =>
          setProject((prev) => ({
            ...prev,
            economics: {
              ...prev.economics,
              currency: prev.economics.currency === 'INR' ? 'USD' : 'INR',
            },
          }))
        }
        onRunOptimize={() => void handleRunOptimize()}
        onOpenExport={() => setExportModalOpen(true)}
        isCalculating={isCalculating}
        isOptimizing={isOptimizing}
        serverlessOk={serverlessOk}
      />

      {/* Top KPI Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 border-b border-slate-800 bg-slate-950 px-4 py-2 font-mono tabular-nums">
        <div className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5">
          <Clock className="h-4 w-4 text-cyan-400 shrink-0" />
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Cutting Time</div>
            <div className="text-sm font-bold text-white">
              {(summary.cuttingTimeSec + summary.rampTimeSec).toFixed(1)}s
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5">
          <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
          <div>
            <div className="text-[10px] text-slate-400 uppercase">
              Cycle / Part ({project.machine.spindleCount}×SP)
            </div>
            <div className="text-sm font-bold text-emerald-300">
              {summary.effectivePartCycleTimeSec.toFixed(1)}s{' '}
              <span className="text-[10px] text-slate-400">
                ({summary.partsPerHour.toFixed(1)}/hr)
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5">
          <Gauge className="h-4 w-4 text-cyan-400 shrink-0" />
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Peak Power</div>
            <div
              className={`text-sm font-bold ${
                summary.peakPowerPct > 100
                  ? 'text-rose-400'
                  : summary.peakPowerPct > project.economics.safetyMarginPct
                    ? 'text-amber-300'
                    : 'text-cyan-300'
              }`}
            >
              {summary.peakPowerKw} kW ({summary.peakPowerPct}%)
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5">
          <Flame className="h-4 w-4 text-amber-400 shrink-0" />
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Peak Torque</div>
            <div
              className={`text-sm font-bold ${
                summary.peakTorquePct > 100
                  ? 'text-rose-400'
                  : summary.peakTorquePct > project.economics.safetyMarginPct
                    ? 'text-amber-300'
                    : 'text-amber-300'
              }`}
            >
              {summary.peakTorqueNm} Nm ({summary.peakTorquePct}%)
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5">
          <DollarSign className="h-4 w-4 text-emerald-400 shrink-0" />
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Cost / Part</div>
            <div className="text-sm font-bold text-emerald-300">{costVal}</div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5">
          <AlertTriangle
            className={`h-4 w-4 shrink-0 ${
              summary.overloadCount > 0
                ? 'text-rose-400'
                : summary.warningCount > 0
                  ? 'text-amber-400'
                  : 'text-emerald-400'
            }`}
          />
          <div>
            <div className="text-[10px] text-slate-400 uppercase">17-4 PH Status</div>
            <div className="text-xs font-bold text-slate-100">
              {summary.overloadCount > 0
                ? `${summary.overloadCount} Overload!`
                : summary.warningCount > 0
                  ? `${summary.warningCount} Advisory`
                  : 'All Safe'}
            </div>
          </div>
        </div>
      </div>

      {/* Main 3-Column CAM Workspace */}
      <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
        {/* Left Sidebar: STEP Tools & Machining Areas */}
        <aside className="flex w-full lg:w-[330px] shrink-0 flex-col border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950 min-h-0">
          <div className="grid grid-cols-2 border-b border-slate-800 bg-slate-900/70 p-1">
            <button
              onClick={() => setLeftTab('areas')}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
                leftTab === 'areas'
                  ? 'bg-slate-800 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5" /> Machining Areas
            </button>
            <button
              onClick={() => setLeftTab('tools')}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
                leftTab === 'tools'
                  ? 'bg-slate-800 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" /> STEP Tools
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {leftTab === 'areas' ? (
              <AreaPanel
                areas={project.areas}
                tools={project.tools}
                operations={summary.operations}
                activeOp={activeOp}
                selectedAreaId={selectedAreaId}
                onSelectArea={handleSelectArea}
                onUpdateArea={handleUpdateArea}
                onAddArea={() => handleAddArea()}
                onDuplicateArea={handleDuplicateArea}
                onDeleteArea={handleDeleteArea}
              />
            ) : (
              <ToolPanel
                tools={project.tools}
                activeOp={activeOp}
                selectedToolId={selectedToolId}
                onSelectTool={setSelectedToolId}
                onImportTool={handleImportTool}
                onUpdateTool={handleUpdateTool}
              />
            )}
          </div>
        </aside>

        {/* Center: 3D CAM Viewport */}
        <main className="flex-1 min-h-[340px] p-2.5 bg-slate-950">
          <CamViewport3D
            stock={project.stock}
            areas={project.areas.filter(
              (a) => activeOp === 'ALL' || a.opSeq === activeOp
            )}
            operations={summary.operations}
            tools={project.tools}
            selectedAreaId={selectedAreaId}
            onSelectArea={handleSelectArea}
            stepMeshes={stepMeshes}
            drawMode={drawMode}
            onToggleDrawMode={() => setDrawMode((d) => !d)}
            onCreateAreaFromDraw={(rect) => handleAddArea(rect)}
          />
        </main>

        {/* Right Sidebar: Telemetry / Cycle Time / Optimizer */}
        <aside className="flex w-full lg:w-[390px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-950 min-h-0">
          <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-900/70 p-1">
            <button
              onClick={() => setRightTab('telemetry')}
              className={`rounded-md py-1.5 text-[11px] font-semibold transition ${
                rightTab === 'telemetry'
                  ? 'bg-slate-800 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Power & Torque
            </button>
            <button
              onClick={() => setRightTab('cycle')}
              className={`rounded-md py-1.5 text-[11px] font-semibold transition ${
                rightTab === 'cycle'
                  ? 'bg-slate-800 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Cycle Time
            </button>
            <button
              onClick={() => setRightTab('optimize')}
              className={`rounded-md py-1.5 text-[11px] font-semibold transition ${
                rightTab === 'optimize'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Optimizer
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {rightTab === 'telemetry' && (
              <TelemetryPanel
                summary={summary}
                machine={project.machine}
                material={activeMaterial}
                selectedAreaId={selectedAreaId}
                onSelectArea={handleSelectArea}
              />
            )}
            {rightTab === 'cycle' && (
              <CycleTimePanel
                summary={summary}
                machine={project.machine}
                currency={currency}
                inrPerUsd={project.economics.inrPerUsd}
                selectedAreaId={selectedAreaId}
                onSelectArea={handleSelectArea}
              />
            )}
            {rightTab === 'optimize' && (
              <OptimizerPanel
                summary={summary}
                economics={project.economics}
                onUpdateEconomics={(eco) =>
                  setProject((prev) => ({ ...prev, economics: eco }))
                }
                optimizationResult={optimizationResult}
                onRunOptimize={() => void handleRunOptimize()}
                onApplyOptimizations={handleApplyOptimizations}
                isOptimizing={isOptimizing}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Modals */}
      <MachineModal
        isOpen={machineModalOpen}
        onClose={() => setMachineModalOpen(false)}
        machine={project.machine}
        presets={MACHINE_PRESETS}
        onChangeMachine={(m) =>
          setProject((prev) => ({
            ...prev,
            machine: m,
            economics: { ...prev.economics, machineRateINRPerHr: m.hourlyRateINR },
          }))
        }
      />

      <ExportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        partNumber={project.partNumber}
        materialId={project.materialId}
        machine={project.machine}
        tools={project.tools}
        areas={project.areas}
        economics={project.economics}
        activeOp={activeOp}
      />
    </div>
  );
}
