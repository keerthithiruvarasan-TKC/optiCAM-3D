'use client';

import React from 'react';
import {
  AlertTriangle,
  Copy,
  Layers,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AreaShape,
  FeatureType,
  MachiningArea,
  MachiningCycle,
  OperationResult,
  OperationSeq,
  ToolDefinition,
} from '@/lib/cam/types';
import { getCycleDisplayName } from '@/lib/cam/universalProject';

interface AreaPanelProps {
  areas: MachiningArea[];
  tools: ToolDefinition[];
  operations: OperationResult[];
  activeOp: OperationSeq | 'ALL';
  selectedAreaId: string | null;
  onSelectArea: (id: string) => void;
  onUpdateArea: (area: MachiningArea) => void;
  onAddArea: () => void;
  onAutoGenerateAreas: () => void;
  onDuplicateArea: (area: MachiningArea) => void;
  onDeleteArea: (id: string) => void;
}

const CYCLES: MachiningCycle[] = [
  'high_feed',
  'face_mill_zig',
  'trochoidal_hem',
  'adaptive_clearing',
  'plunge_roughing',
  'circular_bore_mill',
  'conventional_pocket',
  'contour_finish',
  'spiral_finish',
  'rest_machining',
  'chipbreak_drill',
  'peck_drill',
  'rigid_tap',
  'helical_threadmill',
  'ream',
  'chamfer_2d',
  'back_chamfer',
];

const FEATURE_TYPES: FeatureType[] = [
  'face',
  'pocket',
  'contour',
  'slot',
  'hole',
  'thread',
  'chamfer',
];

const SHAPES: AreaShape[] = [
  'rectangle',
  'stadium',
  'circle',
  'contour_oval',
  'slot',
  'hole_pattern',
];

export function AreaPanel({
  areas,
  tools,
  operations,
  activeOp,
  selectedAreaId,
  onSelectArea,
  onUpdateArea,
  onAddArea,
  onAutoGenerateAreas,
  onDuplicateArea,
  onDeleteArea,
}: AreaPanelProps) {
  const visibleAreas = areas.filter(
    (a) => activeOp === 'ALL' || a.opSeq === activeOp
  );
  const selected =
    areas.find((a) => a.id === selectedAreaId) ?? visibleAreas[0] ?? null;

  const opResultMap = new Map(operations.map((o) => [o.areaId, o]));

  return (
    <div className="flex h-full flex-col gap-2.5 overflow-y-auto p-3">
      {/* Step Header */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5">
        <div className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider">
          Step 4 · Machining Areas & Cycles
        </div>
        <p className="text-[10px] text-slate-300 mt-0.5">
          Auto-generate areas from your component/STEP model, draw regions directly on the 3D solid, or add custom operations.
        </p>
      </div>

      {/* Header & Action Buttons */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 text-xs font-bold text-slate-300">
          <Layers className="h-3.5 w-3.5 text-cyan-400" />
          <span>Areas ({visibleAreas.length})</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={onAutoGenerateAreas}
            className="flex items-center gap-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-2 py-1 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/30 transition"
            title="Auto-detect and generate datum facing, pockets, contour & holes using your Step 3 tools"
          >
            <Sparkles className="h-3 w-3" /> Auto-Detect
          </button>
          <button
            onClick={onAddArea}
            className="flex items-center gap-1 rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-2 py-1 text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/30 transition"
          >
            <Plus className="h-3 w-3" /> Add
          </button>
        </div>
      </div>

      {visibleAreas.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/50 p-4 text-center space-y-2">
          <div className="text-xs font-semibold text-slate-200">
            No Machining Areas Defined Yet
          </div>
          <p className="text-[10px] text-slate-400">
            Click <strong>Auto-Detect</strong> to generate machining features from your component, or use <strong>Draw Area</strong> on the 3D solid.
          </p>
          <button
            onClick={onAutoGenerateAreas}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-cyan-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
          >
            <Sparkles className="h-3.5 w-3.5" /> Auto-Detect Features from 3D Component
          </button>
        </div>
      )}

      {/* Area List */}
      <div className="flex flex-col gap-1 max-h-56 overflow-y-auto pr-0.5">
        {visibleAreas.map((area) => {
          const isSelected = selected?.id === area.id;
          const opRes = opResultMap.get(area.id);
          return (
            <div
              key={area.id}
              onClick={() => onSelectArea(area.id)}
              className={`cursor-pointer rounded-lg border px-2.5 py-1.5 transition ${
                isSelected
                  ? 'border-cyan-500/80 bg-cyan-500/10'
                  : 'border-slate-800 bg-slate-900/50 hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={area.enabled}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      onUpdateArea({ ...area, enabled: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-cyan-500 rounded cursor-pointer"
                  />
                  <span
                    className={`truncate text-[11px] font-semibold ${
                      area.enabled ? 'text-slate-100' : 'text-slate-500 line-through'
                    }`}
                  >
                    {area.name}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {opRes?.status === 'overload' && (
                    <span className="h-2 w-2 rounded-full bg-rose-500" title="Spindle/Thermal Overload" />
                  )}
                  {opRes?.status === 'warning' && (
                    <AlertTriangle className="h-3 w-3 text-amber-400" />
                  )}
                  <span className="font-mono text-[10px] text-cyan-300 tabular-nums">
                    {opRes ? `${opRes.totalOpTimeSec.toFixed(1)}s` : '--'}
                  </span>
                </div>
              </div>
              <div className="mt-0.5 flex items-center justify-between pl-5 text-[10px] text-slate-400">
                <span className="truncate">{getCycleDisplayName(area.cycle)}</span>
                <span className="font-mono text-slate-500">
                  {area.width}×{area.length} · Z{area.zBottom}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Area Parameter Editor */}
      {selected && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <span className="text-[11px] font-bold text-cyan-300 truncate max-w-[180px]">
              Edit: {selected.name}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => onDuplicateArea(selected)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                title="Duplicate Area"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => onDeleteArea(selected.id)}
                className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                title="Delete Area"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Name & Feature */}
          <div className="space-y-1.5 text-[11px]">
            <input
              type="text"
              value={selected.name}
              onChange={(e) => onUpdateArea({ ...selected, name: e.target.value })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
            <div className="grid grid-cols-3 gap-1.5">
              <select
                value={selected.opSeq}
                onChange={(e) =>
                  onUpdateArea({ ...selected, opSeq: e.target.value as OperationSeq })
                }
                className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-[10px] text-slate-200"
              >
                <option value="OP10">OP10</option>
                <option value="OP20">OP20</option>
                <option value="OP30">OP30</option>
                <option value="OP40">OP40</option>
                <option value="OP50">OP50</option>
                <option value="OP60">OP60</option>
              </select>
              <select
                value={selected.featureType}
                onChange={(e) =>
                  onUpdateArea({
                    ...selected,
                    featureType: e.target.value as FeatureType,
                  })
                }
                className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-[10px] text-slate-200"
              >
                {FEATURE_TYPES.map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </select>
              <select
                value={selected.shape}
                onChange={(e) =>
                  onUpdateArea({ ...selected, shape: e.target.value as AreaShape })
                }
                className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-[10px] text-slate-200"
              >
                {SHAPES.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Geometry Coordinates */}
          <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
            <label className="text-slate-400">
              Center X
              <input
                type="number"
                step={0.5}
                value={selected.x}
                onChange={(e) => onUpdateArea({ ...selected, x: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Center Y
              <input
                type="number"
                step={0.5}
                value={selected.y}
                onChange={(e) => onUpdateArea({ ...selected, y: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Width (X)
              <input
                type="number"
                min={1}
                step={0.5}
                value={selected.width}
                onChange={(e) =>
                  onUpdateArea({ ...selected, width: Math.max(1, Number(e.target.value)) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Length (Y)
              <input
                type="number"
                min={1}
                step={0.5}
                value={selected.length}
                onChange={(e) =>
                  onUpdateArea({ ...selected, length: Math.max(1, Number(e.target.value)) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Z Top
              <input
                type="number"
                step={0.2}
                value={selected.zTop}
                onChange={(e) =>
                  onUpdateArea({ ...selected, zTop: Number(e.target.value) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Z Bottom
              <input
                type="number"
                step={0.2}
                value={selected.zBottom}
                onChange={(e) =>
                  onUpdateArea({ ...selected, zBottom: Number(e.target.value) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
          </div>

          {/* Tool & New-Age Cycle */}
          <div className="space-y-1.5 text-[11px]">
            <label className="block text-slate-400">
              Assigned Tool (from STEP / Magazine)
              <select
                value={selected.assignedToolId}
                onChange={(e) =>
                  onUpdateArea({ ...selected, assignedToolId: e.target.value })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              >
                {tools.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.opSeq ?? 'ALL'}] {t.toolNumber} {t.name} (Ø{t.diameterMm})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-slate-400">
              Milling Cycle Strategy
              <select
                value={selected.cycle}
                onChange={(e) =>
                  onUpdateArea({
                    ...selected,
                    cycle: e.target.value as MachiningCycle,
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-semibold text-emerald-300"
              >
                {CYCLES.map((c) => (
                  <option key={c} value={c}>
                    {getCycleDisplayName(c)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Cutting Parameters */}
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
            <label className="text-slate-400">
              Vc (m/min)
              <input
                type="number"
                min={5}
                step={2}
                value={selected.params.vc}
                onChange={(e) =>
                  onUpdateArea({
                    ...selected,
                    params: { ...selected.params, vc: Math.max(5, Number(e.target.value)) },
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-amber-300"
              />
            </label>
            <label className="text-slate-400">
              fz (mm/tooth)
              <input
                type="number"
                min={0.005}
                step={0.005}
                value={selected.params.fz}
                onChange={(e) =>
                  onUpdateArea({
                    ...selected,
                    params: {
                      ...selected.params,
                      fz: Math.max(0.005, Number(e.target.value)),
                    },
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-cyan-300"
              />
            </label>
            <label className="text-slate-400">
              Radial ae (mm)
              <input
                type="number"
                min={0.05}
                step={0.1}
                value={selected.params.ae}
                onChange={(e) =>
                  onUpdateArea({
                    ...selected,
                    params: { ...selected.params, ae: Math.max(0.05, Number(e.target.value)) },
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Axial ap (mm)
              <input
                type="number"
                min={0.05}
                step={0.1}
                value={selected.params.ap}
                onChange={(e) =>
                  onUpdateArea({
                    ...selected,
                    params: { ...selected.params, ap: Math.max(0.05, Number(e.target.value)) },
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
