'use client';

import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileUp,
  FlaskConical,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  Wrench,
} from 'lucide-react';
import { Tool3DPreviewCard } from '@/components/Tool3DPreviewCard';
import { parseStlMesh } from '@/lib/cam/cadParsers';
import { estimateToolCostAndEdges } from '@/lib/cam/costEstimator';
import { buildToolProfile } from '@/lib/cam/stepGenerator';
import { extractProfileFromVertices } from '@/lib/cam/stepParser';
import { STANDARD_CARBIDE_TOOLS } from '@/lib/cam/universalProject';
import {
  StepParseDiagnostics,
  ToolCategory,
  ToolDefinition,
} from '@/lib/cam/types';
import { OcctParsedMesh, parseStepBufferWithOcct } from '@/lib/client/occtLoader';

interface Step3ToolsPanelProps {
  tools: ToolDefinition[];
  selectedToolId: string;
  stepMeshes: Record<string, OcctParsedMesh>;
  onSelectTool: (id: string) => void;
  onAddOrUpdateTool: (tool: ToolDefinition, mesh?: OcctParsedMesh | null) => void;
  onDeleteTool: (id: string) => void;
  onReplaceAllTools: (tools: ToolDefinition[]) => void;
  onOpenFullToolViewer: () => void;
  onNextStep: () => void;
}

const CATEGORIES: ToolCategory[] = [
  'high_feed',
  'endmill',
  'bullnose',
  'ballnose',
  'face_mill',
  'drill',
  'chamfer',
  'threadmill',
  'tap',
  'reamer',
  'boring_bar',
  'backchamfer',
  'formtool',
];

export function Step3ToolsPanel({
  tools,
  selectedToolId,
  stepMeshes,
  onSelectTool,
  onAddOrUpdateTool,
  onDeleteTool,
  onReplaceAllTools,
  onOpenFullToolViewer,
  onNextStep,
}: Step3ToolsPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [diag, setDiag] = useState<StepParseDiagnostics | null>(null);
  const [showManualForm, setShowManualForm] = useState(true);

  // Manual Entry Form State
  const [mName, setMName] = useState('Ø10 R0.5 4FL Carbide Bullnose');
  const [mCat, setMCat] = useState<ToolCategory>('bullnose');
  const [mDia, setMDia] = useState(10);
  const [mCornerR, setMCornerR] = useState(0.5);
  const [mTipAngle, setMTipAngle] = useState(140);
  const [mFluteLen, setMFluteLen] = useState(22);
  const [mShankDia, setMShankDia] = useState(10);
  const [mOal, setMOal] = useState(72);
  const [mFlutes, setMFlutes] = useState(4);
  const [mHolder, setMHolder] = useState('HSK-A63 Hydraulic Chuck');
  const [mCostINR, setMCostINR] = useState<string>('');

  const selectedTool =
    tools.find((t) => t.id === selectedToolId) ?? tools[0] ?? null;

  const handleUpload3DTool = async (fileName: string, buffer: ArrayBuffer) => {
    setIsParsing(true);
    try {
      const ext = fileName.split('.').pop()?.toLowerCase() || '';
      if (ext === 'stl') {
        const stl = parseStlMesh(buffer);
        const prof = extractProfileFromVertices(stl.positions, 48);
        const dc = Number(stl.partBounds.widthY.toFixed(2));
        const oal = Number(stl.partBounds.lengthX.toFixed(2));
        const est = estimateToolCostAndEdges({
          category: 'endmill',
          diameterMm: dc,
          overallLengthMm: oal,
          flutes: 4,
          grade: 'PVD AlTiN Carbide',
        });
        const newTool: ToolDefinition = {
          id: `stl-${Date.now().toString(36)}`,
          opSeq: 'ALL',
          toolNumber: `T${String(tools.length + 1).padStart(2, '0')}`,
          name: fileName.replace(/\.stl$/i, ''),
          category: 'endmill',
          diameterMm: dc,
          cornerRadiusMm: 0,
          fluteLengthMm: Number((oal * 0.35).toFixed(1)),
          shankDiameterMm: dc,
          overallLengthMm: oal,
          flutes: 4,
          leadAngleDeg: 90,
          holder: 'HSK-A63 Hydraulic Chuck',
          grade: 'PVD AlTiN Carbide',
          toolCostINR: est.toolCostINR,
          costMode: 'assumed',
          edgesPerTool: est.edgesPerTool,
          stepSource: 'imported_step',
          profile: prof.bins.map((b) => ({ z: b.z, r: b.maxR })),
        };
        onAddOrUpdateTool(newTool, {
          positions: stl.positions,
          normals: stl.normals,
          bins: prof.bins,
          axis: prof.axis,
          boundingBox: stl.boundingBox,
        });
      } else {
        const occt = await parseStepBufferWithOcct(buffer);
        const decoder = new TextDecoder('utf-8', { fatal: false });
        const payload =
          occt && occt.bins.length >= 6
            ? {
                fileName,
                headerText: decoder.decode(buffer.slice(0, 60000)),
                meshProfileBins: occt.bins,
                boundingBox: occt.boundingBox,
              }
            : { fileName, stepContent: decoder.decode(buffer) };

        const res = await fetch('/api/step/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (res.ok && data.tool) {
          const imported: ToolDefinition = {
            ...data.tool,
            opSeq: 'ALL',
            toolNumber: `T${String(tools.length + 1).padStart(2, '0')}`,
          };
          setDiag(data.diagnostics);
          onAddOrUpdateTool(imported, occt);
        }
      }
    } finally {
      setIsParsing(false);
    }
  };

  const handleTestSampleStepTool = async () => {
    setIsParsing(true);
    try {
      const sample = STANDARD_CARBIDE_TOOLS[0];
      const res = await fetch(`/api/step/sample/${sample.id}`);
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      await handleUpload3DTool(`${sample.name}.step`, buf);
    } finally {
      setIsParsing(false);
    }
  };

  const handleAddManualTool = () => {
    const est = estimateToolCostAndEdges({
      category: mCat,
      diameterMm: mDia,
      overallLengthMm: mOal,
      flutes: mFlutes,
      grade: 'PVD AlTiN Carbide',
    });
    const parsedCost = Number(mCostINR);
    const base: Omit<ToolDefinition, 'profile'> = {
      id: `manual-${Date.now().toString(36)}`,
      opSeq: 'ALL',
      toolNumber: `T${String(tools.length + 1).padStart(2, '0')}`,
      name: mName.trim() || `Ø${mDia} ${mCat}`,
      category: mCat,
      diameterMm: Math.max(0.3, mDia),
      cornerRadiusMm:
        mCat === 'drill' || mCat === 'chamfer' ? 0 : Math.max(0, mCornerR),
      tipAngleDeg:
        mCat === 'drill' || mCat === 'chamfer' ? mTipAngle : undefined,
      fluteLengthMm: Math.max(1, mFluteLen),
      shankDiameterMm: Math.max(1, mShankDia),
      overallLengthMm: Math.max(20, mOal),
      flutes: Math.max(1, mFlutes),
      leadAngleDeg:
        mCat === 'high_feed'
          ? 17
          : mCat === 'drill'
            ? mTipAngle / 2
            : mCat === 'chamfer'
              ? 45
              : 90,
      holder: mHolder || 'HSK-A63 Hydraulic Chuck',
      grade: 'PVD AlTiN Carbide',
      toolCostINR: parsedCost > 0 ? parsedCost : est.toolCostINR,
      costMode: parsedCost > 0 ? 'manual' : 'assumed',
      edgesPerTool: est.edgesPerTool,
      stepSource: 'manual_entry',
    };
    const created: ToolDefinition = {
      ...base,
      profile: buildToolProfile(base),
    };
    onAddOrUpdateTool(created);
  };

  return (
    <div className="flex h-full flex-col gap-2.5 overflow-y-auto p-3">
      {/* Step Header */}
      <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider">
            Step 3 · Tool List & 3D STEP Tools
          </span>
          <button
            onClick={onOpenFullToolViewer}
            className="text-[10px] font-semibold text-cyan-300 hover:underline"
          >
            Full CAD/PDF Viewer →
          </button>
        </div>
        <p className="text-[10px] text-slate-300 mt-0.5">
          Add tools manually or upload 3D `.STEP` / `.STL` cutter models. Every tool renders as an exact 3D solid with holder.
        </p>
      </div>

      {/* Live Interactive 3D STEP Tool Preview */}
      {selectedTool && (
        <Tool3DPreviewCard
          tool={selectedTool}
          stepMesh={stepMeshes[selectedTool.id]}
          heightClass="h-44"
        />
      )}

      {/* Upload 3D Tool STEP/STL File */}
      <div className="flex items-center gap-1.5">
        <input
          ref={fileRef}
          type="file"
          accept=".step,.stp,.stl,.STEP,.STP,.STL"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void f.arrayBuffer().then((b) => handleUpload3DTool(f.name, b));
          }}
        />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={isParsing}
          className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/15 py-1.5 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition"
        >
          {isParsing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <FileUp className="h-3.5 w-3.5" />
          )}
          <span>Upload 3D Tool (.STEP / .STL)</span>
        </button>
        <button
          onClick={() => void handleTestSampleStepTool()}
          disabled={isParsing}
          className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-[10px] font-semibold text-slate-200 hover:bg-slate-700"
          title="Test live ISO-10303-21 STEP tool import"
        >
          <FlaskConical className="h-3 w-3 text-cyan-400" /> Sample
        </button>
      </div>

      {diag && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] text-emerald-200">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">
            Imported {diag.fileName} ({diag.sourceMethod})
          </span>
        </div>
      )}

      {/* Manual Tool Entry Card */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <button
            onClick={() => setShowManualForm((s) => !s)}
            className="text-[11px] font-bold text-slate-200 flex items-center gap-1"
          >
            <Plus className="h-3.5 w-3.5 text-emerald-400" />
            Manual Tool Data Entry
          </button>
          <div className="flex items-center gap-1">
            <button
              onClick={() => onReplaceAllTools(STANDARD_CARBIDE_TOOLS)}
              className="flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-300 hover:text-white"
              title="Load Standard 8-Tool Carbide Kit"
            >
              <RotateCcw className="h-2.5 w-2.5" /> Starter Kit
            </button>
            <button
              onClick={() => onReplaceAllTools([])}
              className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-rose-300 hover:bg-rose-500/20"
            >
              Clear
            </button>
          </div>
        </div>

        {showManualForm && (
          <div className="space-y-1.5 text-[10px]">
            <div className="grid grid-cols-2 gap-1.5">
              <input
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="Tool description"
                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              />
              <select
                value={mCat}
                onChange={(e) => setMCat(e.target.value as ToolCategory)}
                className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-cyan-300 font-semibold"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-4 gap-1 font-mono">
              <label className="text-slate-400">
                ØDc
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  value={mDia}
                  onChange={(e) => setMDia(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                />
              </label>
              <label className="text-slate-400">
                {mCat === 'drill' || mCat === 'chamfer' ? 'Tip°' : 'Rad R'}
                <input
                  type="number"
                  step={mCat === 'drill' || mCat === 'chamfer' ? 5 : 0.1}
                  value={mCat === 'drill' || mCat === 'chamfer' ? mTipAngle : mCornerR}
                  onChange={(e) =>
                    mCat === 'drill' || mCat === 'chamfer'
                      ? setMTipAngle(Number(e.target.value))
                      : setMCornerR(Number(e.target.value))
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                />
              </label>
              <label className="text-slate-400">
                Flute L
                <input
                  type="number"
                  min={1}
                  value={mFluteLen}
                  onChange={(e) => setMFluteLen(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                />
              </label>
              <label className="text-slate-400">
                OAL
                <input
                  type="number"
                  min={20}
                  value={mOal}
                  onChange={(e) => setMOal(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1 font-mono">
              <label className="text-slate-400">
                Shank Ø
                <input
                  type="number"
                  min={1}
                  value={mShankDia}
                  onChange={(e) => setMShankDia(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                />
              </label>
              <label className="text-slate-400">
                Flutes z
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={mFlutes}
                  onChange={(e) => setMFlutes(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                />
              </label>
              <label className="text-slate-400">
                Cost ₹ (Auto)
                <input
                  type="number"
                  placeholder="Auto"
                  value={mCostINR}
                  onChange={(e) => setMCostINR(e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-emerald-300"
                />
              </label>
            </div>

            <input
              value={mHolder}
              onChange={(e) => setMHolder(e.target.value)}
              placeholder="Tool Holder (e.g. HSK-A63 / BT40)"
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-200"
            />

            <button
              onClick={handleAddManualTool}
              className="flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-500 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 transition"
            >
              <Plus className="h-3.5 w-3.5" /> Add Tool to Magazine
            </button>
          </div>
        )}
      </div>

      {/* Tool Magazine List */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-400 px-0.5">
          <span className="flex items-center gap-1">
            <Wrench className="h-3 w-3 text-cyan-400" /> Active Tool List ({tools.length})
          </span>
        </div>
        {tools.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-3 text-center text-[11px] text-slate-500">
            No tools yet — add a tool manually above or upload a 3D `.STEP` file.
          </div>
        ) : (
          <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
            {tools.map((t) => (
              <div
                key={t.id}
                onClick={() => onSelectTool(t.id)}
                className={`cursor-pointer flex items-center justify-between rounded-lg border px-2 py-1.5 transition ${
                  selectedTool?.id === t.id
                    ? 'border-cyan-400 bg-cyan-500/15 text-white'
                    : 'border-slate-800 bg-slate-900/50 text-slate-300 hover:bg-slate-900'
                }`}
              >
                <div className="min-w-0 flex-1 pr-1.5">
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-[10px] font-bold text-cyan-400">
                      {t.toolNumber}
                    </span>
                    {t.stepSource === 'imported_step' && (
                      <span className="rounded bg-emerald-500/20 px-1 text-[8px] font-bold text-emerald-300">
                        STEP
                      </span>
                    )}
                    <span className="truncate text-[11px] font-medium">{t.name}</span>
                  </div>
                  <div className="font-mono text-[9px] text-slate-400">
                    Ø{t.diameterMm} · z={t.flutes} · OAL {t.overallLengthMm}
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteTool(t.id);
                  }}
                  className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Next Step CTA */}
      <button
        onClick={onNextStep}
        className="mt-auto flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 py-2.5 text-xs font-bold text-slate-950 shadow-lg hover:brightness-110 transition"
      >
        <span>Next: ④ Machining Areas & Simulation</span>
        <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  );
}
