'use client';

import React from 'react';
import { X } from 'lucide-react';
import { MachineSpec } from '@/lib/cam/types';

interface MachineModalProps {
  isOpen: boolean;
  onClose: () => void;
  machine: MachineSpec;
  presets: MachineSpec[];
  onChangeMachine: (m: MachineSpec) => void;
}

export function MachineModal({
  isOpen,
  onClose,
  machine,
  presets,
  onChangeMachine,
}: MachineModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-bold text-white">
              CNC Machine & Spindle Configuration
            </h2>
            <p className="text-xs text-slate-400">
              Adjust spindle count, S1/S6 power & torque limits, ATC & rapid feeds
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1">
            Machine Preset
          </label>
          <select
            value={machine.id}
            onChange={(e) => {
              const found = presets.find((p) => p.id === e.target.value);
              if (found) onChangeMachine(found);
            }}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {p.spindleCount}×SP · {p.ratedPowerKwS1}kW / {p.maxTorqueNmS1}Nm
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3 font-mono text-xs">
          <label className="text-slate-400">
            Active Spindles
            <input
              type="number"
              min={1}
              max={4}
              value={machine.spindleCount}
              onChange={(e) =>
                onChangeMachine({
                  ...machine,
                  spindleCount: Math.max(1, Math.min(4, Number(e.target.value) || 1)),
                })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
            />
          </label>
          <label className="text-slate-400">
            Max Spindle RPM
            <input
              type="number"
              step={500}
              min={2000}
              value={machine.maxRPM}
              onChange={(e) =>
                onChangeMachine({
                  ...machine,
                  maxRPM: Math.max(2000, Number(e.target.value) || 10000),
                })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
            />
          </label>
          <label className="text-slate-400">
            Rated Power S1 (kW)
            <input
              type="number"
              step={1}
              min={3}
              value={machine.ratedPowerKwS1}
              onChange={(e) =>
                onChangeMachine({
                  ...machine,
                  ratedPowerKwS1: Math.max(3, Number(e.target.value) || 15),
                })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
            />
          </label>
          <label className="text-slate-400">
            Max Torque S1 (Nm)
            <input
              type="number"
              step={5}
              min={10}
              value={machine.maxTorqueNmS1}
              onChange={(e) =>
                onChangeMachine({
                  ...machine,
                  maxTorqueNmS1: Math.max(10, Number(e.target.value) || 80),
                })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
            />
          </label>
          <label className="text-slate-400">
            Rapid Traverse (mm/min)
            <input
              type="number"
              step={1000}
              min={5000}
              value={machine.rapidFeedMmMin}
              onChange={(e) =>
                onChangeMachine({
                  ...machine,
                  rapidFeedMmMin: Math.max(5000, Number(e.target.value) || 30000),
                })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
            />
          </label>
          <label className="text-slate-400">
            ATC Chip-to-Chip (sec)
            <input
              type="number"
              step={0.2}
              min={0.5}
              value={machine.atcTimeSec}
              onChange={(e) =>
                onChangeMachine({
                  ...machine,
                  atcTimeSec: Math.max(0.5, Number(e.target.value) || 3),
                })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
            />
          </label>
        </div>

        <div className="flex justify-end pt-2">
          <button
            onClick={onClose}
            className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
