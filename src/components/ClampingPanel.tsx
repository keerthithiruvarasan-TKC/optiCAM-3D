'use client';

import React from 'react';
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  Lock,
  Plus,
  SquareMousePointer,
  Trash2,
} from 'lucide-react';
import {
  ClampingRigidity,
  ClampingType,
  ClampingZone,
  OperationSeq,
  StockDimensions,
} from '@/lib/cam/types';

interface ClampingPanelProps {
  stock: StockDimensions;
  clampingZones: ClampingZone[];
  selectedClampId: string | null;
  onSelectClamp: (id: string) => void;
  onUpdateClamp: (c: ClampingZone) => void;
  onReplaceAllClamps: (clamps: ClampingZone[]) => void;
  onAddClamp: () => void;
  onDeleteClamp: (id: string) => void;
  drawClampMode: boolean;
  onToggleDrawClampMode: () => void;
  clampCollisionCount: number;
  onNextStep: () => void;
}

export function ClampingPanel({
  stock,
  clampingZones,
  selectedClampId,
  onSelectClamp,
  onUpdateClamp,
  onReplaceAllClamps,
  onAddClamp,
  onDeleteClamp,
  drawClampMode,
  onToggleDrawClampMode,
  clampCollisionCount,
  onNextStep,
}: ClampingPanelProps) {
  const selected =
    clampingZones.find((c) => c.id === selectedClampId) ?? clampingZones[0] ?? null;

  const applyPresetFixture = (type: ClampingType) => {
    const lx = stock.lengthX;
    const wy = stock.widthY;
    const tz = stock.thicknessZ;

    if (type === 'hydraulic_vise') {
      onReplaceAllClamps([
        {
          id: 'clamp-vise-neg-y',
          name: 'Precision Vise Fixed Jaw (-Y)',
          opSeq: 'ALL',
          clampType: 'hydraulic_vise',
          x: 0,
          y: -(wy / 2 + 6),
          zTop: -(tz - 5),
          zBottom: -(tz + 15),
          width: Math.max(20, Math.round(lx * 0.92)),
          length: 14,
          clampingForceKn: 25,
          rigidity: 'high',
          keepOutMarginMm: 1.5,
          enabled: true,
        },
        {
          id: 'clamp-vise-pos-y',
          name: 'Precision Vise Movable Jaw (+Y)',
          opSeq: 'ALL',
          clampType: 'hydraulic_vise',
          x: 0,
          y: wy / 2 + 6,
          zTop: -(tz - 5),
          zBottom: -(tz + 15),
          width: Math.max(20, Math.round(lx * 0.92)),
          length: 14,
          clampingForceKn: 25,
          rigidity: 'high',
          keepOutMarginMm: 1.5,
          enabled: true,
        },
      ]);
    } else if (type === 'toe_clamp') {
      onReplaceAllClamps([
        {
          id: 'clamp-toe-left',
          name: 'Left Top Strap Clamp (-X)',
          opSeq: 'ALL',
          clampType: 'toe_clamp',
          x: -lx / 2 + 7,
          y: 0,
          zTop: 10,
          zBottom: -2,
          width: 16,
          length: Math.min(28, Math.round(wy * 0.4)),
          clampingForceKn: 18,
          rigidity: 'medium',
          keepOutMarginMm: 2.5,
          enabled: true,
        },
        {
          id: 'clamp-toe-right',
          name: 'Right Top Strap Clamp (+X)',
          opSeq: 'ALL',
          clampType: 'toe_clamp',
          x: lx / 2 - 7,
          y: 0,
          zTop: 10,
          zBottom: -2,
          width: 16,
          length: Math.min(28, Math.round(wy * 0.4)),
          clampingForceKn: 18,
          rigidity: 'medium',
          keepOutMarginMm: 2.5,
          enabled: true,
        },
      ]);
    } else if (type === 'three_jaw_chuck') {
      onReplaceAllClamps([
        {
          id: 'clamp-chuck-3jaw',
          name: '3-Jaw Chuck / Collet Grip (-X)',
          opSeq: 'ALL',
          clampType: 'three_jaw_chuck',
          x: -lx / 2 - 8,
          y: 0,
          zTop: 2,
          zBottom: -tz - 2,
          width: 24,
          length: wy + 12,
          clampingForceKn: 32,
          rigidity: 'high',
          keepOutMarginMm: 3.0,
          enabled: true,
        },
      ]);
    } else {
      onReplaceAllClamps([
        {
          id: 'clamp-zero-point',
          name: '4× Zero-Point Pull-Stud Pallet',
          opSeq: 'ALL',
          clampType: 'zero_point_pallet',
          x: 0,
          y: 0,
          zTop: -tz - 0.5,
          zBottom: -tz - 16,
          width: Math.round(lx * 0.8),
          length: Math.round(wy * 0.8),
          clampingForceKn: 38,
          rigidity: 'high',
          keepOutMarginMm: 1.0,
          enabled: true,
        },
      ]);
    }
  };

  return (
    <div className="flex h-full flex-col gap-2.5 overflow-y-auto p-3">
      {/* Step Header */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5">
        <div className="text-[11px] font-bold text-amber-300 uppercase tracking-wider">
          Step 2 · Clamping & Workholding Areas
        </div>
        <p className="text-[10px] text-slate-300 mt-0.5">
          Select how the component is held or drag custom strap clamps directly on the 3D CAD solid.
        </p>
      </div>

      {/* Quick 3D Workholding Presets */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          onClick={() => applyPresetFixture('hydraulic_vise')}
          className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-left text-[10px] hover:border-amber-400 transition"
        >
          <div className="font-bold text-slate-100">Precision Vise Jaws</div>
          <div className="text-[9px] text-slate-400">±Y hardened side jaws</div>
        </button>
        <button
          onClick={() => applyPresetFixture('toe_clamp')}
          className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-left text-[10px] hover:border-amber-400 transition"
        >
          <div className="font-bold text-slate-100">Top Strap / Toe Clamps</div>
          <div className="text-[9px] text-slate-400">±X red keep-out straps</div>
        </button>
        <button
          onClick={() => applyPresetFixture('three_jaw_chuck')}
          className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-left text-[10px] hover:border-amber-400 transition"
        >
          <div className="font-bold text-slate-100">3-Jaw Chuck (Rods)</div>
          <div className="text-[9px] text-slate-400">Radial grip for bars/tubes</div>
        </button>
        <button
          onClick={() => applyPresetFixture('zero_point_pallet')}
          className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-left text-[10px] hover:border-amber-400 transition"
        >
          <div className="font-bold text-slate-100">4× Zero-Point Pallet</div>
          <div className="text-[9px] text-slate-400">5-side full top access</div>
        </button>
      </div>

      {/* Collision Status */}
      {clampCollisionCount > 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-500/15 px-2.5 py-1.5 text-[10px] font-semibold text-rose-200">
          <AlertOctagon className="h-3.5 w-3.5 shrink-0 text-rose-400" />
          <span>{clampCollisionCount} Toolpath-Clamp Collision(s)! Relocate clamp.</span>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] text-emerald-200">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>Workholding keep-out clearance verified.</span>
        </div>
      )}

      {/* Clamping Zones Header + Draw Button */}
      <div className="flex items-center justify-between gap-1">
        <span className="flex items-center gap-1 text-xs font-bold text-slate-200">
          <Lock className="h-3.5 w-3.5 text-amber-400" />
          Clamping Zones ({clampingZones.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={onToggleDrawClampMode}
            className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold border transition ${
              drawClampMode
                ? 'border-amber-400 bg-amber-500 text-slate-950 animate-pulse'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            }`}
          >
            <SquareMousePointer className="h-3 w-3" />
            {drawClampMode ? 'Drag on 3D...' : 'Draw 3D'}
          </button>
          <button
            onClick={onAddClamp}
            className="flex items-center gap-0.5 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700"
          >
            <Plus className="h-3 w-3" /> Add
          </button>
        </div>
      </div>

      {/* Clamp List */}
      <div className="flex flex-col gap-1 max-h-32 overflow-y-auto">
        {clampingZones.map((cl) => (
          <div
            key={cl.id}
            onClick={() => onSelectClamp(cl.id)}
            className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11px] transition ${
              selected?.id === cl.id
                ? 'border-amber-500/80 bg-amber-500/10'
                : 'border-slate-800 bg-slate-900/50 hover:bg-slate-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 min-w-0">
                <input
                  type="checkbox"
                  checked={cl.enabled}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => onUpdateClamp({ ...cl, enabled: e.target.checked })}
                  className="accent-amber-500"
                />
                <span className="truncate font-semibold text-slate-100">{cl.name}</span>
              </div>
              <span className="font-mono text-[9px] text-amber-300">{cl.opSeq}</span>
            </div>
            <div className="pl-5 text-[10px] text-slate-400 font-mono">
              {cl.clampType.replace(/_/g, ' ')} · {cl.clampingForceKn}kN · margin {cl.keepOutMarginMm}mm
            </div>
          </div>
        ))}
      </div>

      {/* Clamp Editor */}
      {selected && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2 text-[10px]">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1">
            <span className="font-bold text-amber-300 truncate max-w-[190px]">
              Edit: {selected.name}
            </span>
            <button
              onClick={() => onDeleteClamp(selected.id)}
              className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <input
            value={selected.name}
            onChange={(e) => onUpdateClamp({ ...selected, name: e.target.value })}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
          />

          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={selected.clampType}
              onChange={(e) =>
                onUpdateClamp({ ...selected, clampType: e.target.value as ClampingType })
              }
              className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-200"
            >
              <option value="hydraulic_vise">Hydraulic Vise</option>
              <option value="toe_clamp">Toe / Strap Clamp</option>
              <option value="zero_point_pallet">Zero-Point Stud</option>
              <option value="three_jaw_chuck">3-Jaw Chuck</option>
              <option value="custom_fixture_pin">Fixture Pin/Clamp</option>
            </select>
            <select
              value={selected.rigidity}
              onChange={(e) =>
                onUpdateClamp({ ...selected, rigidity: e.target.value as ClampingRigidity })
              }
              className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-200"
            >
              <option value="high">High Rigidity</option>
              <option value="medium">Medium Rigidity</option>
              <option value="light_thinwall">Light / Thin-Wall</option>
            </select>
          </div>

          <div className="grid grid-cols-3 gap-1.5 font-mono">
            <label className="text-slate-400">
              Center X
              <input
                type="number"
                value={selected.x}
                onChange={(e) => onUpdateClamp({ ...selected, x: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Center Y
              <input
                type="number"
                value={selected.y}
                onChange={(e) => onUpdateClamp({ ...selected, y: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              OP Scope
              <select
                value={selected.opSeq}
                onChange={(e) =>
                  onUpdateClamp({
                    ...selected,
                    opSeq: e.target.value as OperationSeq | 'ALL',
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1 py-1 text-slate-100"
              >
                <option value="ALL">ALL</option>
                <option value="OP10">OP10</option>
                <option value="OP20">OP20</option>
                <option value="OP30">OP30</option>
                <option value="OP40">OP40</option>
                <option value="OP50">OP50</option>
              </select>
            </label>
            <label className="text-slate-400">
              Width X
              <input
                type="number"
                min={2}
                value={selected.width}
                onChange={(e) =>
                  onUpdateClamp({ ...selected, width: Math.max(2, Number(e.target.value)) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Length Y
              <input
                type="number"
                min={2}
                value={selected.length}
                onChange={(e) =>
                  onUpdateClamp({ ...selected, length: Math.max(2, Number(e.target.value)) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Z Top / Bot
              <div className="flex gap-1 mt-0.5">
                <input
                  type="number"
                  value={selected.zTop}
                  onChange={(e) => onUpdateClamp({ ...selected, zTop: Number(e.target.value) })}
                  className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 text-slate-100"
                />
                <input
                  type="number"
                  value={selected.zBottom}
                  onChange={(e) => onUpdateClamp({ ...selected, zBottom: Number(e.target.value) })}
                  className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 text-slate-100"
                />
              </div>
            </label>
          </div>
        </div>
      )}

      {/* Next Step CTA */}
      <button
        onClick={onNextStep}
        className="mt-auto flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-cyan-500 py-2.5 text-xs font-bold text-slate-950 shadow-lg hover:brightness-110 transition"
      >
        <span>Next: ③ Tool List & 3D STEP Tools</span>
        <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  );
}
