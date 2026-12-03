'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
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
import { ControllerOutputViewer } from '@/components/ControllerOutputViewer';
import { CycleTimePanel } from '@/components/CycleTimePanel';
import { ExportModal } from '@/components/ExportModal';
import { GeminiStrategistViewer } from '@/components/GeminiStrategistViewer';
import { HeaderBar, WorkspaceMainView } from '@/components/HeaderBar';
import { MachineModal } from '@/components/MachineModal';
import { OptimizerPanel } from '@/components/OptimizerPanel';
import { Step1ComponentPanel } from '@/components/Step1ComponentPanel';
import { Step3ToolsPanel } from '@/components/Step3ToolsPanel';
import { TelemetryPanel } from '@/components/TelemetryPanel';
import { ToolListViewer } from '@/components/ToolListViewer';
import { ParsedPartMesh } from '@/lib/cam/cadParsers';
import { MACHINE_PRESETS } from '@/lib/cam/machines';
import { getMaterialById, MATERIALS } from '@/lib/cam/materials';
import { evaluateSetup } from '@/lib/cam/physicsEngine';
import { createUniversalBlankProject } from '@/lib/cam/universalProject';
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

type WorkflowStep = 1 | 2 | 3 | 4;

export default function OptiCamWorkspacePage() {
  const [project, setProject] = useState<ProjectState>(() =>
    createUniversalBlankProject()
  );
  const [partMesh, setPartMesh] = useState<ParsedPartMesh | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceMainView>('studio');

  // Guided Sequential 1 -> 2 -> 3 -> 4 CAD/CAM Pipeline
  const [workflowStep, setWorkflowStep] = useState<WorkflowStep>(1);
  const [activeOp, setActiveOp] = useState<OperationSeq | 'ALL'>('ALL');
  const [rightTab, setRightTab] = useState<'telemetry' | 'cycle' | 'optimize'>('telemetry');

  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [selectedClampId, setSelectedClampId] = useState<string | null>('clamp-vise-neg-y');
  const [selectedToolId, setSelectedToolId] = useState<string>('std-t01-hfm25');
  const [stepMeshes, setStepMeshes] = useState<Record<string, OcctParsedMesh>>({});

  const [aiSession, setAiSession] = useState<AiUserSession>({
    connected: false,
    tier: 'free_tier',
    userName: 'CAM Engineer',
    apiKey: '',
    preferredModel: 'gemini-2.5-flash',
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(AI_STORAGE_KEY);
      if (raw) {
        setAiSession(JSON.parse(raw) as AiUserSession);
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
    const p = createUniversalBlankProject();
    return evaluateSetup(
      p.areas,
      p.tools,
      getMaterialById(p.materialId),
      p.machine,
      p.economics,
      'ALL',
      { stock: p.stock, clampingZones: p.clampingZones }
    );
  });

  const [optimizationResult, setOptimizationResult] =
    useState<OptimizationResult | null>(null);
  const [isCalculating, setIsCalculating] = useState(false);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [serverlessOk, setServerlessOk] = useState(true);
  const [drawMode, setDrawMode] = useState<ViewportDrawMode>('none');

  const [machineModalOpen, setMachineModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const availableOps = useMemo<(OperationSeq | 'ALL')[]>(() => {
    const set = new Set<OperationSeq>();
    for (const a of project.areas) set.add(a.opSeq);
    if (set.size === 0) set.add('OP10');
    const ordered: OperationSeq[] = (
      ['OP10', 'OP20', 'OP30', 'OP40', 'OP50', 'OP60'] as OperationSeq[]
    ).filter((op) => set.has(op));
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

  const handleAutoGenerateAreas = () => {
    if (project.tools.length === 0) {
      setWorkflowStep(3);
      return;
    }
    const mat = getMaterialById(project.materialId);
    const faceTool =
      project.tools.find((t) => t.category === 'high_feed' || t.category === 'face_mill') ??
      project.tools[0];
    const roughTool =
      project.tools.find((t) => t.category === 'bullnose' || t.category === 'endmill') ??
      project.tools[0];
    const finishTool =
      project.tools.find((t) => t.category === 'endmill' && t.diameterMm <= 8) ??
      roughTool;
    const drillTool =
      project.tools.find((t) => t.category === 'drill') ?? project.tools[0];

    const lx = project.stock.lengthX;
    const wy = project.stock.widthY;
    const tz = project.stock.thicknessZ;
    const form = project.stock.form ?? 'rectangular_block';

    // Check if top strap clamps sit on +-X ends so facing clears them automatically
    const hasTopToeClamps = (project.clampingZones ?? []).some(
      (c) => c.enabled && c.clampType === 'toe_clamp'
    );
    const faceW = hasTopToeClamps ? Math.max(24, lx - 44) : lx;
    const faceDepth =
      form === 'near_net_mim_casting' ? project.stock.skinAllowanceMm ?? 0.8 : 1.5;

    const generated: MachiningArea[] = [
      {
        id: `auto-face-${Date.now().toString(36)}`,
        opSeq: 'OP10',
        name: 'OP10-01 Datum Top Face Milling',
        featureType: 'face',
        shape: 'rectangle',
        x: 0,
        y: 0,
        width: Number(faceW.toFixed(1)),
        length: Number(wy.toFixed(1)),
        zTop: 0,
        zBottom: -faceDepth,
        cornerRadiusMm: 0,
        targetRaUm: 1.2,
        toleranceMm: 0.04,
        assignedToolId: faceTool.id,
        cycle: faceTool.category === 'high_feed' ? 'high_feed' : 'face_mill_zig',
        params: {
          vc: mat.recommendedVc.high_feed,
          fz: Number((mat.defaultHm.high_feed * 1.45).toFixed(4)),
          ae: Number((faceTool.diameterMm * 0.65).toFixed(2)),
          ap: Number(Math.min(faceDepth, 0.55).toFixed(2)),
          coolantPressureBar: 35,
        },
        enabled: true,
      },
    ];

    // Use real detected pocket terraces from uploaded 3D .STEP/.STL mesh if present!
    const detectedPockets = (partMesh?.detectedFeatures ?? []).filter(
      (f) => f.type === 'pocket_floor'
    );

    if (detectedPockets.length > 0) {
      detectedPockets.forEach((p, idx) => {
        const zBot = Math.min(-faceDepth - 1, p.zLevelMm - faceDepth);
        generated.push({
          id: `auto-step-pocket-${idx}-${Date.now().toString(36)}`,
          opSeq: 'OP10',
          name: `OP10-0${idx + 2} Detected 3D STEP Cavity (${p.widthMm}×${p.lengthMm})`,
          featureType: 'pocket',
          shape: 'rectangle',
          x: p.xCenterMm,
          y: p.yCenterMm,
          width: p.widthMm,
          length: p.lengthMm,
          zTop: -faceDepth,
          zBottom: Number(zBot.toFixed(2)),
          cornerRadiusMm: 4,
          targetRaUm: 1.2,
          toleranceMm: 0.03,
          assignedToolId: roughTool.id,
          cycle: 'trochoidal_hem',
          params: {
            vc: mat.recommendedVc.trochoidal_hem,
            fz: Number((mat.defaultHm.trochoidal_hem * 1.65).toFixed(4)),
            ae: Number((roughTool.diameterMm * 0.1).toFixed(2)),
            ap: Number(Math.min(Math.abs(zBot + faceDepth), roughTool.diameterMm * 1.3).toFixed(2)),
            coolantPressureBar: 40,
          },
          enabled: true,
        });
      });
    } else {
      const pDepth = Number((faceDepth + Math.min(10, tz * 0.42)).toFixed(2));
      generated.push({
        id: `auto-pocket-${Date.now().toString(36)}`,
        opSeq: 'OP10',
        name: 'OP10-02 Primary Internal Pocket (Trochoidal HEM)',
        featureType: 'pocket',
        shape: form === 'cylindrical_rod' || form === 'hollow_tube' ? 'circle' : 'stadium',
        x: 0,
        y: 0,
        width: Number((lx * 0.56).toFixed(1)),
        length: Number((wy * 0.54).toFixed(1)),
        zTop: -faceDepth,
        zBottom: -pDepth,
        cornerRadiusMm: 6,
        islandAreaRatio: 0.15,
        targetRaUm: 1.2,
        toleranceMm: 0.03,
        assignedToolId: roughTool.id,
        cycle: 'trochoidal_hem',
        params: {
          vc: mat.recommendedVc.trochoidal_hem,
          fz: Number((mat.defaultHm.trochoidal_hem * 1.65).toFixed(4)),
          ae: Number((roughTool.diameterMm * 0.1).toFixed(2)),
          ap: Number(Math.min(pDepth - faceDepth, roughTool.diameterMm * 1.3).toFixed(2)),
          coolantPressureBar: 40,
        },
        enabled: true,
      });
    }

    if (!hasTopToeClamps) {
      const contourBot = Number((-Math.max(4, tz - 6.5)).toFixed(2));
      generated.push({
        id: `auto-contour-${Date.now().toString(36)}`,
        opSeq: 'OP10',
        name: 'OP10-03 Outer Profile Finish Contour',
        featureType: 'contour',
        shape: form === 'cylindrical_rod' || form === 'hollow_tube' ? 'circle' : 'rectangle',
        x: 0,
        y: 0,
        width: Number((lx - 3).toFixed(1)),
        length: Number((wy - 3).toFixed(1)),
        zTop: -faceDepth,
        zBottom: contourBot,
        cornerRadiusMm: 4,
        targetRaUm: 1.2,
        toleranceMm: 0.02,
        assignedToolId: finishTool.id,
        cycle: 'contour_finish',
        params: {
          vc: mat.recommendedVc.contour_finish,
          fz: mat.defaultHm.contour_finish,
          ae: 0.25,
          ap: Number(Math.min(6, finishTool.diameterMm).toFixed(2)),
          coolantPressureBar: 35,
        },
        enabled: true,
      });
    }

    generated.push({
      id: `auto-holes-${Date.now().toString(36)}`,
      opSeq: 'OP10',
      name: `OP10-04 (4x) Ø${drillTool.diameterMm} Mounting Holes`,
      featureType: 'hole',
      shape: 'hole_pattern',
      x: 0,
      y: 0,
      width: Number((lx * 0.72).toFixed(1)),
      length: Number((wy * 0.68).toFixed(1)),
      zTop: -faceDepth,
      zBottom: Number((-Math.min(tz, faceDepth + 12)).toFixed(2)),
      cornerRadiusMm: drillTool.diameterMm / 2,
      holeCount: 4,
      holeDiameterMm: drillTool.diameterMm,
      targetRaUm: 1.6,
      toleranceMm: 0.04,
      assignedToolId: drillTool.id,
      cycle: 'chipbreak_drill',
      params: {
        vc: mat.recommendedVc.chipbreak_drill,
        fz: mat.defaultHm.chipbreak_drill,
        ae: drillTool.diameterMm,
        ap: 12,
        coolantPressureBar: 45,
      },
      enabled: true,
    });

    setProject((prev) => ({ ...prev, areas: generated }));
    setActiveOp('OP10');
    setSelectedAreaId(generated[0].id);
    setSelectedToolId(generated[0].assignedToolId);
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
      project.tools.find((t) => t.id === selectedToolId) ?? project.tools[0];
    if (!defaultTool) {
      setWorkflowStep(3);
      return;
    }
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
      zBottom: -4.5,
      cornerRadiusMm: 4,
      targetRaUm: 1.2,
      toleranceMm: 0.03,
      assignedToolId: defaultTool.id,
      cycle,
      params: {
        vc: material.recommendedVc[cycle],
        fz: material.defaultHm[cycle],
        ae: Number((defaultTool.diameterMm * 0.12).toFixed(2)),
        ap: 4.5,
        coolantPressureBar: 40,
      },
      enabled: true,
    };

    setProject((prev) => ({
      ...prev,
      areas: [...prev.areas, newArea],
    }));
    setSelectedAreaId(newArea.id);
    setWorkflowStep(4);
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
        ? `3D Strap Clamp (${rect.width}×${rect.length})`
        : 'Custom Top Strap Clamp',
      opSeq: activeOp,
      clampType: 'toe_clamp',
      x: rect?.x ?? -project.stock.lengthX / 2 + 10,
      y: rect?.y ?? 0,
      zTop: 8,
      zBottom: -2,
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
    setWorkflowStep(2);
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
    if (project.areas.length === 0) {
      handleAutoGenerateAreas();
      return;
    }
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
        onOpenComponentWizard={() => {
          setActiveView('studio');
          setWorkflowStep(1);
        }}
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
            <div className="text-[9px] text-slate-400 uppercase">Safety & Clamps</div>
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
            {/* Left Guided 1 -> 2 -> 3 -> 4 CAD/CAM Setup Sidebar */}
            <aside className="flex w-full lg:w-[360px] shrink-0 flex-col border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950 min-h-0">
              {/* 1-2-3-4 Interactive Workflow Stepper */}
              <div className="grid grid-cols-4 gap-0.5 border-b border-slate-800 bg-slate-900 p-1">
                <button
                  onClick={() => setWorkflowStep(1)}
                  className={`flex flex-col items-center justify-center rounded-md py-1 text-[10px] font-bold transition ${
                    workflowStep === 1
                      ? 'bg-cyan-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Box className="h-3.5 w-3.5 mb-0.5" />
                  <span>1. Part</span>
                </button>
                <button
                  onClick={() => setWorkflowStep(2)}
                  className={`flex flex-col items-center justify-center rounded-md py-1 text-[10px] font-bold transition ${
                    workflowStep === 2
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5 mb-0.5" />
                  <span>2. Clamp</span>
                </button>
                <button
                  onClick={() => setWorkflowStep(3)}
                  className={`flex flex-col items-center justify-center rounded-md py-1 text-[10px] font-bold transition ${
                    workflowStep === 3
                      ? 'bg-cyan-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Wrench className="h-3.5 w-3.5 mb-0.5" />
                  <span>3. Tools</span>
                </button>
                <button
                  onClick={() => setWorkflowStep(4)}
                  className={`flex flex-col items-center justify-center rounded-md py-1 text-[10px] font-bold transition ${
                    workflowStep === 4
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5 mb-0.5" />
                  <span>4. Areas</span>
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-hidden">
                {workflowStep === 1 && (
                  <Step1ComponentPanel
                    partNumber={project.partNumber}
                    partName={project.partName}
                    materialId={project.materialId}
                    stock={project.stock}
                    componentInfo={project.componentInfo}
                    hasUploaded3DMesh={Boolean(partMesh)}
                    onUpdatePartMeta={(pn, name) =>
                      setProject((prev) => ({ ...prev, partNumber: pn, partName: name }))
                    }
                    onChangeMaterial={(id) =>
                      setProject((prev) => ({ ...prev, materialId: id }))
                    }
                    onUpdateStock={(nextStock) =>
                      setProject((prev) => ({ ...prev, stock: nextStock }))
                    }
                    onLoadUploadedPart={(payload) => {
                      setPartMesh(payload.partMesh);
                      setOptimizationResult(null);
                      setProject((prev) => ({
                        ...prev,
                        partNumber: payload.partNumber,
                        partName: payload.partName,
                        componentInfo: payload.componentInfo,
                        stock: payload.stock,
                        areas: [],
                      }));
                    }}
                    onClearUploadedMesh={() => setPartMesh(null)}
                    onNextStep={() => setWorkflowStep(2)}
                  />
                )}

                {workflowStep === 2 && (
                  <ClampingPanel
                    stock={project.stock}
                    clampingZones={clampingZones}
                    selectedClampId={selectedClampId}
                    onSelectClamp={setSelectedClampId}
                    onUpdateClamp={handleUpdateClamp}
                    onReplaceAllClamps={(clamps) => {
                      setProject((prev) => ({ ...prev, clampingZones: clamps }));
                      setSelectedClampId(clamps[0]?.id ?? null);
                    }}
                    onAddClamp={() => handleAddClamp()}
                    onDeleteClamp={handleDeleteClamp}
                    drawClampMode={drawMode === 'clamp'}
                    onToggleDrawClampMode={() =>
                      setDrawMode((m) => (m === 'clamp' ? 'none' : 'clamp'))
                    }
                    clampCollisionCount={summary.clampCollisionCount ?? 0}
                    onNextStep={() => setWorkflowStep(3)}
                  />
                )}

                {workflowStep === 3 && (
                  <Step3ToolsPanel
                    tools={project.tools}
                    selectedToolId={selectedToolId}
                    stepMeshes={stepMeshes}
                    onSelectTool={setSelectedToolId}
                    onAddOrUpdateTool={handleAddOrUpdateTool}
                    onDeleteTool={handleDeleteTool}
                    onReplaceAllTools={(nextTools) => {
                      setProject((prev) => ({ ...prev, tools: nextTools }));
                      setSelectedToolId(nextTools[0]?.id ?? '');
                    }}
                    onOpenFullToolViewer={() => setActiveView('tools')}
                    onNextStep={() => setWorkflowStep(4)}
                  />
                )}

                {workflowStep === 4 && (
                  <AreaPanel
                    areas={project.areas}
                    tools={project.tools}
                    operations={summary.operations}
                    activeOp={activeOp}
                    selectedAreaId={selectedAreaId}
                    onSelectArea={handleSelectArea}
                    onUpdateArea={handleUpdateArea}
                    onAddArea={() => handleAddArea()}
                    onAutoGenerateAreas={handleAutoGenerateAreas}
                    onDuplicateArea={handleDuplicateArea}
                    onDeleteArea={handleDeleteArea}
                  />
                )}
              </div>
            </aside>

            {/* Center: Exact 3D CAD PBR Viewport */}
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
            <aside className="flex w-full lg:w-[385px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-950 min-h-0">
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
