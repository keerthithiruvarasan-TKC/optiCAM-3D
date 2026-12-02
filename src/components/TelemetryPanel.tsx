'use client';

import React from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Gauge,
} from 'lucide-react';
import {
  MachineSpec,
  MaterialSpec,
  OperationResult,
  SetupSummary,
} from '@/lib/cam/types';

interface TelemetryPanelProps {
  summary: SetupSummary;
  machine: MachineSpec;
  material: MaterialSpec;
  selectedAreaId: string | null;
  onSelectArea: (id: string) => void;
}

export function TelemetryPanel({
  summary,
  machine,
  material,
  selectedAreaId,
  onSelectArea,
}: TelemetryPanelProps) {
  const selectedOp: OperationResult | undefined =
    summary.operations.find((o) => o.areaId === selectedAreaId) ??
    summary.operations[0];

  // SVG Spindle Power & Torque Curve Dimensions
  const W = 400;
  const H = 165;
  const padL = 36;
  const padR = 36;
  const padT = 16;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxP = Math.max(machine.peakPowerKwS6 * 1.1, 10);
  const maxT = Math.max(machine.maxTorqueNmS6 * 1.1, 20);
  const maxRpm = machine.maxRPM;

  const mapX = (rpm: number) => padL + (Math.min(rpm, maxRpm) / maxRpm) * plotW;
  const mapYP = (kw: number) => padT + plotH - (Math.min(kw, maxP) / maxP) * plotH;
  const mapYT = (nm: number) => padT + plotH - (Math.min(nm, maxT) / maxT) * plotH;

  const pts = machine.powerCurvePoints;
  const pS1Path = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapX(p.rpm).toFixed(1)} ${mapYP(p.powerS1Kw).toFixed(1)}`)
    .join(' ');
  const pS6Path = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapX(p.rpm).toFixed(1)} ${mapYP(p.powerS6Kw).toFixed(1)}`)
    .join(' ');
  const tS1Path = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapX(p.rpm).toFixed(1)} ${mapYT(p.torqueS1Nm).toFixed(1)}`)
    .join(' ');

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      {/* Spindle Power & Torque Curve */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <Gauge className="h-3.5 w-3.5 text-cyan-400" />
            <span>Spindle Power & Torque Envelope</span>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            {machine.taper} · {machine.maxRPM} RPM
          </span>
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40 rounded-lg bg-slate-950 border border-slate-800">
          {/* Grid */}
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line
              key={f}
              x1={padL}
              y1={padT + plotH * (1 - f)}
              x2={W - padR}
              y2={padT + plotH * (1 - f)}
              stroke="#1e293b"
              strokeWidth={1}
            />
          ))}

          {/* Curves */}
          <path d={pS6Path} fill="none" stroke="#0891b2" strokeWidth={1.2} strokeDasharray="4 3" />
          <path d={pS1Path} fill="none" stroke="#22d3ee" strokeWidth={2} />
          <path d={tS1Path} fill="none" stroke="#f59e0b" strokeWidth={1.6} />

          {/* Operation Operating Points */}
          {summary.operations.map((op) => {
            const cx = mapX(op.rpm);
            const cyP = mapYP(op.motorPowerKw);
            const cyT = mapYT(op.torqueNm);
            const isSel = op.areaId === selectedOp?.areaId;
            const fill =
              op.status === 'overload'
                ? '#ef4444'
                : op.status === 'warning'
                  ? '#f59e0b'
                  : '#10b981';

            return (
              <g
                key={op.areaId}
                className="cursor-pointer"
                onClick={() => onSelectArea(op.areaId)}
              >
                <circle
                  cx={cx}
                  cy={cyP}
                  r={isSel ? 5 : 3.2}
                  fill={fill}
                  stroke={isSel ? '#ffffff' : '#0f172a'}
                  strokeWidth={isSel ? 1.5 : 1}
                />
                <circle
                  cx={cx}
                  cy={cyT}
                  r={isSel ? 3.5 : 2.2}
                  fill="#fbbf24"
                  opacity={0.75}
                />
              </g>
            );
          })}

          {/* Axes Labels */}
          <text x={4} y={padT + 6} fill="#22d3ee" fontSize="8" fontFamily="monospace">
            {Math.round(maxP)}kW
          </text>
          <text x={4} y={padT + plotH} fill="#64748b" fontSize="8" fontFamily="monospace">
            0
          </text>
          <text x={W - 32} y={padT + 6} fill="#f59e0b" fontSize="8" fontFamily="monospace">
            {Math.round(maxT)}Nm
          </text>
          <text x={padL} y={H - 6} fill="#64748b" fontSize="8" fontFamily="monospace">
            0 RPM
          </text>
          <text x={W - 76} y={H - 6} fill="#64748b" fontSize="8" fontFamily="monospace">
            {maxRpm} RPM
          </text>
        </svg>

        <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="h-0.5 w-3 bg-cyan-400 inline-block" /> S1 Power (kW)
            </span>
            <span className="flex items-center gap-1">
              <span className="h-0.5 w-3 bg-amber-400 inline-block" /> S1 Torque (Nm)
            </span>
          </div>
          <span className="font-mono text-slate-300">
            Corner: {machine.cornerRPM} RPM
          </span>
        </div>
      </div>

      {/* Selected Operation Physics Telemetry */}
      {selectedOp && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <Activity className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
              <span className="truncate text-xs font-bold text-white">
                {selectedOp.areaName}
              </span>
            </div>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                selectedOp.status === 'overload'
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  : selectedOp.status === 'warning'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              }`}
            >
              {selectedOp.status}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] tabular-nums">
            <div className="rounded bg-slate-950 p-1.5 border border-slate-800/80">
              <div className="text-slate-500">Speed / RPM</div>
              <div className="text-slate-100 font-bold">
                {selectedOp.rpm} <span className="text-slate-400">({selectedOp.effectiveVc} m/m)</span>
              </div>
            </div>
            <div className="rounded bg-slate-950 p-1.5 border border-slate-800/80">
              <div className="text-slate-500">Table Feed</div>
              <div className="text-cyan-300 font-bold">{selectedOp.feedMmMin} mm/m</div>
            </div>
            <div className="rounded bg-slate-950 p-1.5 border border-slate-800/80">
              <div className="text-slate-500">MRR (Q)</div>
              <div className="text-emerald-300 font-bold">{selectedOp.mrrCm3Min} cm³/m</div>
            </div>

            <div className="rounded bg-slate-950 p-1.5 border border-slate-800/80">
              <div className="text-slate-500">Motor Power</div>
              <div className="text-cyan-300 font-bold">
                {selectedOp.motorPowerKw} kW ({selectedOp.spindlePowerPct}%)
              </div>
            </div>
            <div className="rounded bg-slate-950 p-1.5 border border-slate-800/80">
              <div className="text-slate-500">Spindle Torque</div>
              <div className="text-amber-300 font-bold">
                {selectedOp.torqueNm} Nm ({selectedOp.spindleTorquePct}%)
              </div>
            </div>
            <div className="rounded bg-slate-950 p-1.5 border border-slate-800/80">
              <div className="text-slate-500">Cutting Force Fc</div>
              <div className="text-slate-100 font-bold">{selectedOp.fcNewton} N</div>
            </div>

            <div className="rounded bg-slate-950 p-1.5 border border-slate-800/80">
              <div className="text-slate-500">Chip hm / RCTF</div>
              <div className="text-slate-200 font-bold">
                {selectedOp.hmMm} mm ({selectedOp.rctf}×)
              </div>
            </div>
            <div className="rounded bg-slate-950 p-1.5 border border-slate-800/80">
              <div className="text-slate-500">Deflection / Ra</div>
              <div className="text-slate-200 font-bold">
                {selectedOp.deflectionUm}µm / {selectedOp.predictedRaUm}µm
              </div>
            </div>
            <div className="rounded bg-slate-950 p-1.5 border border-slate-800/80">
              <div className="text-slate-500">Taylor Tool Life</div>
              <div
                className={`font-bold ${
                  selectedOp.taylorToolLifeMin < 20 ? 'text-rose-400' : 'text-emerald-300'
                }`}
              >
                {selectedOp.taylorToolLifeMin} min
              </div>
            </div>
          </div>

          {/* Warnings / Metallurgy Advice */}
          {selectedOp.warnings.length > 0 ? (
            <div className="space-y-1">
              {selectedOp.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className={`flex items-start gap-1.5 rounded-lg border px-2 py-1.5 text-[10px] ${
                    selectedOp.status === 'overload'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  {selectedOp.status === 'overload' ? (
                    <AlertOctagon className="h-3.5 w-3.5 shrink-0 text-rose-400 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" />
                  )}
                  <span>{w}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>
                Safe cutting envelope for {material.name} (kc={selectedOp.kcNmm2} N/mm²).
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
