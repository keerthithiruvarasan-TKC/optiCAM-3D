'use client';

import React from 'react';
import {
  AlertOctagon,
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
  StockForm,
} from '@/lib/cam/types';

interface ClampingPanelProps {
  stock: StockDimensions;
  onUpdateStock: (s: StockDimensions) => void;
  clampingZones: ClampingZone[];
  selectedClampId: string | null;
  onSelectClamp: (id: string) => void;
  onUpdateClamp: (c: ClampingZone) => void;
  onAddClamp: () => void;
  onDeleteClamp: (id: string) => void;
  drawClampMode: boolean;
  onToggleDrawClampMode: () => void;
  clampCollisionCount: number;
}

export function ClampingPanel({
  stock,
  onUpdateStock,
  clampingZones,
  selectedClampId,
  onSelectClamp,
  onUpdateClamp,
  onAddClamp,
  onDeleteClamp,
  drawClampMode,
  onToggleDrawClampMode,
  clampCollisionCount,
}: ClampingPanelProps) {
  const selected =
    clampingZones.find((c) => c.id === selectedClampId) ?? clampingZones[0] ?? null;

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      {/* Stock Blank Condition Quick Editor */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
        <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
          Raw Blank Form & Dimensions
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[10px]">
          <select
            value={stock.form ?? 'rectangular_block'}
            onChange={(e) =>
              onUpdateStock({ ...stock, form: e.target.value as StockForm })
            }
            className="col-span-2 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100 font-semibold"
          >
            <option value="rectangular_block">Rectangular Block / Billet</option>
            <option value="cylindrical_rod">Cylindrical Rod / Round Bar</option>
            <option value="hollow_tube">Hollow Tube / Pipe</option>
            <option value="near_net_mim_casting">MIM / Cast Near-Net Blank</option>
            <option value="plate_sheet">Ground Plate / Sheet</option>
          </select>

          <label className="text-slate-400 font-mono">
            Len X
            <input
              type="number"
              value={stock.lengthX}
              onChange={(e) =>
                onUpdateStock({ ...stock, lengthX: Math.max(5, Number(e.target.value)) })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
            />
          </label>
          <label className="text-slate-400 font-mono">
            {stock.form === 'cylindrical_rod' || stock.form === 'hollow_tube'
              ? 'Bar OD Ø'
              : 'Width Y'}
            <input
              type="number"
              value={
                stock.form === 'cylindrical_rod' || stock.form === 'hollow_tube'
                  ? (stock.outerDiameterMm ?? stock.widthY)
                  : stock.widthY
              }
              onChange={(e) => {
                const v = Math.max(5, Number(e.target.value));
                onUpdateStock({
                  ...stock,
                  widthY: v,
                  outerDiameterMm:
                    stock.form === 'cylindrical_rod' || stock.form === 'hollow_tube'
                      ? v
                      : stock.outerDiameterMm,
                  thicknessZ:
                    stock.form === 'cylindrical_rod' || stock.form === 'hollow_tube'
                      ? v
                      : stock.thicknessZ,
                });
              }}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
            />
          </label>
        </div>
      </div>

      {/* Collision Status Banner */}
      {clampCollisionCount > 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-500/15 px-2.5 py-2 text-[11px] font-semibold text-rose-200">
          <AlertOctagon className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{clampCollisionCount} Toolpath-Clamp Collision(s)! Relocate clamp or edit area.</span>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] text-emerald-200">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>All toolpaths clear clamping keep-out zones.</span>
        </div>
      )}

      {/* Clamping Zones Header + Draw Button */}
      <div className="flex items-center justify-between gap-1">
        <span className="flex items-center gap-1 text-xs font-bold text-slate-200">
          <Lock className="h-3.5 w-3.5 text-amber-400" />
          Clamps ({clampingZones.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={onToggleDrawClampMode}
            className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold border transition ${
              drawClampMode
                ? 'border-amber-400 bg-amber-500 text-slate-950 animate-pulse'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            }`}
            title="Click and drag on 3D stock to place a clamp keep-out zone"
          >
            <SquareMousePointer className="h-3 w-3" />
            {drawClampMode ? 'Drag Clamp...' : 'Draw 3D'}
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
      <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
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
              Edit Clamp: {selected.name}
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
              Margin (mm)
              <input
                type="number"
                min={0}
                step={0.5}
                value={selected.keepOutMarginMm}
                onChange={(e) =>
                  onUpdateClamp({
                    ...selected,
                    keepOutMarginMm: Math.max(0, Number(e.target.value)),
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-amber-300"
              />
            </label>
            <label className="text-slate-400">
              Z Top
              <input
                type="number"
                value={selected.zTop}
                onChange={(e) => onUpdateClamp({ ...selected, zTop: Number(e.target.value) })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Z Bottom
              <input
                type="number"
                value={selected.zBottom}
                onChange={(e) =>
                  onUpdateClamp({ ...selected, zBottom: Number(e.target.value) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Force (kN)
              <input
                type="number"
                min={1}
                value={selected.clampingForceKn}
                onChange={(e) =>
                  onUpdateClamp({
                    ...selected,
                    clampingForceKn: Math.max(1, Number(e.target.value)),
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
