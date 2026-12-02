'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  DollarSign,
  Flame,
  Gauge,
  Layers,
  Lock,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { AreaPanel } from '@/components/AreaPanel';
import { CamViewport3D, ViewportDrawMode } from '@/components/CamViewport3D';
import { ClampingPanel } from '@/components/ClampingPanel';
import { ComponentWizardModal } from '@/components/ComponentWizardModal';
import { ControllerOutputViewer } from '@/components/ControllerOutputViewer';
import { CycleTimePanel } from '@/components/CycleTimePanel';
import { ExportModal } from '@/components/ExportModal';
import { GeminiStrategistViewer } from '@/components/GeminiStrategistViewer';
import { HeaderBar, WorkspaceMainView } from '@/components/HeaderBar';
import { MachineModal } from '@/components/MachineModal';
import { OptimizerPanel } from '@/components/OptimizerPanel';
import { TelemetryPanel } from '@/components/TelemetryPanel';
import { ToolListViewer } from '@/components/ToolListViewer';
import { ToolPanel } from '@/components/ToolPanel';
import { ParsedPartMesh } from '@/lib/cam/cadParsers';
import { createInitialIndomimProject } from '@/lib/cam/indomimProject';
import { MACHINE_PRESETS } from '@/lib/cam/machines';
import { getMaterialById, MATERIALS } from '@/lib/cam/materials';
import { evaluateSetup } from '@/lib/cam/physicsEngine';
import {
  AiStrategyResponse,
  AiUserSession,
  ClampingZone,
  MachiningArea,
  OperationSeq,
  OptimizationResult,
  ProjectState,
  SetupSummary,
  ToolDefinition,
} from '@/lib/cam/types';
import { OcctParsedMesh } from '@/lib/client/occtLoader';

const AI_STORAGE_KEY = 'opticam_ai_session_v1';

export default function OptiCamWorkspacePage() {
  const [project, setProject] = useState<ProjectState>(() =>
    createInitialIndomimProject()
  );
  const [partMesh, setPartMesh] = useState<ParsedPartMesh | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceMainView>('studio');

  const [activeOp, setActiveOp] = useState<OperationSeq | 'ALL'>('OP30');
  const [leftTab, setLeftTab] = useState<'areas' | 'clamps' | 'tools'>('areas');
  const [rightTab, setRightTab] = useState<'telemetry' | 'cycle' | 'optimize'>('telemetry');

  const [selectedAreaId, setSelectedAreaId] = useState<string | null>('op30-a1');
  const [selectedClampId, setSelectedClampId] = useState<string | null>('clamp-vise-front');
  const [selectedToolId, setSelectedToolId] = useState<string>('op30-t1');
  const [stepMeshes, setStepMeshes] = useState<Record<string, OcctParsedMesh>>({});

  const [aiSession, setAiSession] = useState<AiUserSession>({
    connected: false,
    tier: 'free_tier',
    userName: 'CAM Engineer',
    apiKey: '',
    preferredModel: 'gemini-2.5-flash',
  });

  // Restore saved browser AI session if present
  useEffect(() => {
    try {
      const raw = localStorage.getItem(AI_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AiUserSession;
        setAiSession(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleUpdateAiSession = (next: AiUserSession) => {
    setAiSession(next);
    try {
      localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const [summary, setSummary] = useState<SetupSummary>(() => {
    const p = createInitialIndomimProject();
    return evaluateSetup(
      p.areas,
      p.tools,
      getMaterialById(p.materialId),
      p.machine,
      p.economics,
      'OP30',
      { stock: p.stock, clampingZones: p.clampingZones }
    );
  });

  const [optimizationResult, setOptimizationResult] =
    useState<OptimizationResult | null>(null);
  const [isCalculating, setIsCalculating] = useState(false);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [serverlessOk, setServerlessOk] = useState(true);
  const [drawMode, setDrawMode] = useState<ViewportDrawMode>('none');

  const [wizardOpen, setWizardOpen] = useState(false);
  const [machineModalOpen, setMachineModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // Dynamically compute OP tabs present in project
  const availableOps = useMemo<(OperationSeq | 'ALL')[]>(() => {
    const set = new Set<OperationSeq>();
    for (const a of project.areas) set.add(a.opSeq);
    if (set.size === 0) set.add('OP10');
    const ordered: OperationSeq[] = ['OP10', 'OP20', 'OP30', 'OP40', 'OP50', 'OP60'].filter(
      (op) => set.has(op as OperationSeq)
    ) as OperationSeq[];
    return [...ordered, 'ALL'];
  }, [project.areas]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => setServerlessOk(r.ok))
      .catch(() => setServerlessOk(false));
  }, []);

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
            stock: nextProject.stock,
            clampingZones: nextProject.clampingZones ?? [],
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
        setSummary(
          evaluateSetup(
            nextProject.areas,
            nextProject.tools,
            getMaterialById(nextProject.materialId),
            nextProject.machine,
            nextProject.economics,
            nextOp,
            {
              stock: nextProject.stock,
              clampingZones: nextProject.clampingZones,
            }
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

  const handleAddOrUpdateTool = (tool: ToolDefinition, mesh?: OcctParsedMesh | null) => {
    if (mesh) {
      setStepMeshes((prev) => ({ ...prev, [tool.id]: mesh }));
    }
    setProject((prev) => {
      const exists = prev.tools.some((t) => t.id === tool.id);
      return {
        ...prev,
        tools: exists
          ? prev.tools.map((t) => (t.id === tool.id ? tool : t))
          : [tool, ...prev.tools],
      };
    });
    setSelectedToolId(tool.id);
  };

  const handleDeleteTool = (id: string) => {
    if (project.tools.length <= 1) return;
    setProject((prev) => ({
      ...prev,
      tools: prev.tools.filter((t) => t.id !== id),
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
    const targetOp: OperationSeq =
      activeOp === 'ALL' ? (availableOps[0] === 'ALL' ? 'OP10' : availableOps[0]) : activeOp;
    const defaultTool =
      project.tools.find((t) => t.id === selectedToolId) ??
      project.tools.find((t) => t.opSeq === targetOp) ??
      project.tools[0];
    const material = getMaterialById(project.materialId);
    const cycle =
      defaultTool.category === 'high_feed'
        ? 'high_feed'
        : defaultTool.category === 'drill'
          ? 'chipbreak_drill'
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
    setDrawMode('none');
  };

  const handleAddClamp = (rect?: {
    x: number;
    y: number;
    width: number;
    length: number;
  }) => {
    const newClamp: ClampingZone = {
      id: `clamp-${Date.now().toString(36)}`,
      name: rect
        ? `3D Toe Clamp (${rect.width}×${rect.length})`
        : 'Custom Toe / Strap Clamp',
      opSeq: activeOp,
      clampType: 'toe_clamp',
      x: rect?.x ?? -project.stock.lengthX / 2 + 10,
      y: rect?.y ?? 0,
      zTop: 6,
      zBottom: -3,
      width: rect?.width ?? 16,
      length: rect?.length ?? 22,
      clampingForceKn: 20,
      rigidity: 'medium',
      keepOutMarginMm: 2.0,
      enabled: true,
    };
    setProject((prev) => ({
      ...prev,
      clampingZones: [...(prev.clampingZones ?? []), newClamp],
    }));
    setSelectedClampId(newClamp.id);
    setLeftTab('clamps');
    setDrawMode('none');
  };

  const handleUpdateClamp = (updated: ClampingZone) => {
    setProject((prev) => ({
      ...prev,
      clampingZones: (prev.clampingZones ?? []).map((c) =>
        c.id === updated.id ? updated : c
      ),
    }));
  };

  const handleDeleteClamp = (id: string) => {
    setProject((prev) => ({
      ...prev,
      clampingZones: (prev.clampingZones ?? []).filter((c) => c.id !== id),
    }));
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
    setActiveView('studio');
    setRightTab('optimize');
    try {
      const res = await fetch('/api/cam/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          materialId: project.materialId,
          machine: project.machine,
          stock: project.stock,
          clampingZones: project.clampingZones ?? [],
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

  const handleApplyAiCycleUpgrades = (
    upgrades: AiStrategyResponse['cycleUpgrades']
  ) => {
    setProject((prev) => ({
      ...prev,
      tools: prev.tools.map((t) => ({
        ...t,
        overrideRpm: undefined,
        overrideFeed: undefined,
      })),
      areas: prev.areas.map((area) => {
        const match = upgrades.find(
          (u) => u.areaId === area.id || u.areaName === area.name
        );
        if (!match) return area;
        return {
          ...area,
          cycle: match.suggestedCycle,
          params: {
            ...area.params,
            vc: match.vc || area.params.vc,
            fz: match.fz || area.params.fz,
            ae: match.ae || area.params.ae,
            ap: match.ap || area.params.ap,
          },
        };
      }),
    }));
    setActiveView('studio');
  };

  const activeMaterial = getMaterialById(project.materialId);
  const currency = project.economics.currency;
  const costVal =
    currency === 'INR'
      ? `₹${summary.totalCostPerPartINR.toFixed(2)}`
      : `$${summary.totalCostPerPartUSD.toFixed(3)}`;

  const clampingZones = project.clampingZones ?? [];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <HeaderBar
        partNumber={project.partNumber}
        partName={project.partName}
        activeView={activeView}
        onChangeView={setActiveView}
        onOpenComponentWizard={() => setWizardOpen(true)}
        availableOps={availableOps}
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
        aiSession={aiSession}
        isCalculating={isCalculating}
        isOptimizing={isOptimizing}
        serverlessOk={serverlessOk}
      />

      {/* Top KPI Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 border-b border-slate-800 bg-slate-950 px-4 py-1.5 font-mono tabular-nums">
        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1">
          <Clock className="h-4 w-4 text-cyan-400 shrink-0" />
          <div>
            <div className="text-[9px] text-slate-400 uppercase">Cutting Time</div>
            <div className="text-xs font-bold text-white">
              {(summary.cuttingTimeSec + summary.rampTimeSec).toFixed(1)}s
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1">
          <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
          <div>
            <div className="text-[9px] text-slate-400 uppercase">
              Cycle / Part ({project.machine.spindleCount}×SP)
            </div>
            <div className="text-xs font-bold text-emerald-300">
              {summary.effectivePartCycleTimeSec.toFixed(1)}s{' '}
              <span className="text-[9px] text-slate-400">
                ({summary.partsPerHour.toFixed(1)}/hr)
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1">
          <Gauge className="h-4 w-4 text-cyan-400 shrink-0" />
          <div>
            <div className="text-[9px] text-slate-400 uppercase">Peak Power</div>
            <div
              className={`text-xs font-bold ${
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

        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1">
          <Flame className="h-4 w-4 text-amber-400 shrink-0" />
          <div>
            <div className="text-[9px] text-slate-400 uppercase">Peak Torque</div>
            <div className="text-xs font-bold text-amber-300">
              {summary.peakTorqueNm} Nm ({summary.peakTorquePct}%)
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1">
          <DollarSign className="h-4 w-4 text-emerald-400 shrink-0" />
          <div>
            <div className="text-[9px] text-slate-400 uppercase">Cost / Part</div>
            <div className="text-xs font-bold text-emerald-300">{costVal}</div>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1">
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
            <div className="text-[9px] text-slate-400 uppercase">Process & Clamps</div>
            <div className="text-[11px] font-bold text-slate-100">
              {(summary.clampCollisionCount ?? 0) > 0
                ? `${summary.clampCollisionCount} Clamp Hit!`
                : summary.overloadCount > 0
                  ? `${summary.overloadCount} Overload!`
                  : summary.warningCount > 0
                    ? `${summary.warningCount} Advisory`
                    : 'All Safe'}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Switcher */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {activeView === 'studio' && (
          <div className="flex flex-1 min-h-0 flex-col lg:flex-row w-full">
            {/* Left Sidebar: Areas / Clamping / Tools */}
            <aside className="flex w-full lg:w-[335px] shrink-0 flex-col border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950 min-h-0">
              <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-900/70 p-1">
                <button
                  onClick={() => setLeftTab('areas')}
                  className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold transition ${
                    leftTab === 'areas'
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Layers className="h-3 w-3" /> Areas
                </button>
                <button
                  onClick={() => setLeftTab('clamps')}
                  className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold transition ${
                    leftTab === 'clamps'
                      ? 'bg-slate-800 text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Lock className="h-3 w-3" /> Clamps
                </button>
                <button
                  onClick={() => setLeftTab('tools')}
                  className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold transition ${
                    leftTab === 'tools'
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Wrench className="h-3 w-3" /> Tools
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-hidden">
                {leftTab === 'areas' && (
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
                )}
                {leftTab === 'clamps' && (
                  <ClampingPanel
                    stock={project.stock}
                    onUpdateStock={(s) => setProject((prev) => ({ ...prev, stock: s }))}
                    clampingZones={clampingZones}
                    selectedClampId={selectedClampId}
                    onSelectClamp={setSelectedClampId}
                    onUpdateClamp={handleUpdateClamp}
                    onAddClamp={() => handleAddClamp()}
                    onDeleteClamp={handleDeleteClamp}
                    drawClampMode={drawMode === 'clamp'}
                    onToggleDrawClampMode={() =>
                      setDrawMode((m) => (m === 'clamp' ? 'none' : 'clamp'))
                    }
                    clampCollisionCount={summary.clampCollisionCount ?? 0}
                  />
                )}
                {leftTab === 'tools' && (
                  <ToolPanel
                    tools={project.tools}
                    activeOp={activeOp}
                    selectedToolId={selectedToolId}
                    onSelectTool={setSelectedToolId}
                    onImportTool={handleAddOrUpdateTool}
                    onUpdateTool={handleAddOrUpdateTool}
                  />
                )}
              </div>
            </aside>

            {/* Center: 3D CAM Viewport */}
            <main className="flex-1 min-h-[340px] p-2.5 bg-slate-950">
              <CamViewport3D
                stock={project.stock}
                partMesh={partMesh}
                clampingZones={clampingZones.filter(
                  (c) => activeOp === 'ALL' || c.opSeq === 'ALL' || c.opSeq === activeOp
                )}
                areas={project.areas.filter(
                  (a) => activeOp === 'ALL' || a.opSeq === activeOp
                )}
                operations={summary.operations}
                tools={project.tools}
                selectedAreaId={selectedAreaId}
                onSelectArea={handleSelectArea}
                stepMeshes={stepMeshes}
                drawMode={drawMode}
                onSetDrawMode={setDrawMode}
                onCreateAreaFromDraw={(rect) => handleAddArea(rect)}
                onCreateClampFromDraw={(rect) => handleAddClamp(rect)}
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
                    machine={project.machine}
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
        )}

        {activeView === 'tools' && (
          <ToolListViewer
            tools={project.tools}
            operations={summary.operations}
            stepMeshes={stepMeshes}
            currency={currency}
            inrPerUsd={project.economics.inrPerUsd}
            aiSession={aiSession}
            onAddOrUpdateTool={handleAddOrUpdateTool}
            onDeleteTool={handleDeleteTool}
            onBulkReplaceTools={(nextTools) =>
              setProject((prev) => ({ ...prev, tools: nextTools }))
            }
          />
        )}

        {activeView === 'controller' && (
          <ControllerOutputViewer
            partNumber={project.partNumber}
            partName={project.partName}
            materialId={project.materialId}
            machine={project.machine}
            stock={project.stock}
            clampingZones={clampingZones}
            tools={project.tools}
            areas={project.areas}
            economics={project.economics}
            activeOp={activeOp}
            onChangeController={(controllerId) =>
              setProject((prev) => ({
                ...prev,
                economics: { ...prev.economics, controllerId },
              }))
            }
          />
        )}

        {activeView === 'ai' && (
          <GeminiStrategistViewer
            partNumber={project.partNumber}
            materialId={project.materialId}
            machine={project.machine}
            stock={project.stock}
            clampingZones={clampingZones}
            tools={project.tools}
            areas={project.areas}
            economics={project.economics}
            aiSession={aiSession}
            onUpdateAiSession={handleUpdateAiSession}
            onApplyAiCycleUpgrades={handleApplyAiCycleUpgrades}
          />
        )}
      </div>

      {/* Universal Component Upload & Clamping Wizard */}
      <ComponentWizardModal
        isOpen={wizardOpen}
        onClose={() => setWizardOpen(false)}
        currentMaterialId={project.materialId}
        existingTools={project.tools}
        onApplyNewComponent={(payload) => {
          setPartMesh(payload.partMesh);
          setOptimizationResult(null);
          setProject((prev) => ({
            ...prev,
            projectId: `univ-${Date.now().toString(36)}`,
            partNumber: payload.partNumber,
            partName: payload.partName,
            materialId: payload.materialId,
            componentInfo: payload.componentInfo,
            stock: payload.stock,
            clampingZones: payload.clampingZones,
            tools: payload.tools,
            areas: payload.areas,
          }));
          const firstOp = payload.areas[0]?.opSeq ?? 'ALL';
          setActiveOp(firstOp);
          setSelectedAreaId(payload.areas[0]?.id ?? null);
          setSelectedClampId(payload.clampingZones[0]?.id ?? null);
          setSelectedToolId(payload.tools[0]?.id ?? '');
          setActiveView('studio');
        }}
        onRestoreIndomimPreset={() => {
          const preset = createInitialIndomimProject();
          setPartMesh(null);
          setOptimizationResult(null);
          setProject(preset);
          setActiveOp('OP30');
          setSelectedAreaId('op30-a1');
          setSelectedToolId('op30-t1');
          setActiveView('studio');
        }}
      />

      <MachineModal
        isOpen={machineModalOpen}
        onClose={() => setMachineModalOpen(false)}
        machine={project.machine}
        presets={MACHINE_PRESETS}
        onChangeMachine={(m) =>
          setProject((prev) => ({
            ...prev,
            machine: m,
            economics: {
              ...prev.economics,
              machineRateINRPerHr:
                prev.economics.machineRateMode === 'assumed'
                  ? prev.economics.machineRateINRPerHr
                  : m.hourlyRateINR,
            },
          }))
        }
      />

      <ExportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        partNumber={project.partNumber}
        materialId={project.materialId}
        machine={project.machine}
        stock={project.stock}
        clampingZones={clampingZones}
        tools={project.tools}
        areas={project.areas}
        economics={project.economics}
        activeOp={activeOp}
      />
    </div>
  );
}
