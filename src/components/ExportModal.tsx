'use client';

import React, { useState } from 'react';
import { Code2, Download, FileSpreadsheet, Loader2, X } from 'lucide-react';
import { CONTROLLERS } from '@/lib/cam/controllers';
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

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  partNumber: string;
  materialId: string;
  machine: MachineSpec;
  stock: StockDimensions;
  clampingZones: ClampingZone[];
  tools: ToolDefinition[];
  areas: MachiningArea[];
  economics: EconomicsConfig;
  activeOp: OperationSeq | 'ALL';
}

export function ExportModal({
  isOpen,
  onClose,
  partNumber,
  materialId,
  machine,
  stock,
  clampingZones,
  tools,
  areas,
  economics,
  activeOp,
}: ExportModalProps) {
  const [loading, setLoading] = useState(false);
  const [controllerId, setControllerId] = useState<ControllerFamily>(
    economics.controllerId ?? 'siemens_840d'
  );
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewFormat, setPreviewFormat] = useState<'csv' | 'gcode' | 'json'>('gcode');

  if (!isOpen) return null;

  const generateExport = async (format: 'csv' | 'gcode' | 'json', download: boolean) => {
    setLoading(true);
    setPreviewFormat(format);
    try {
      const res = await fetch('/api/cam/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format,
          controllerId,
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
      setPreviewText(data.content);

      if (download && data.content) {
        const ext = data.fileExtension || (format === 'gcode' ? 'nc' : format);
        const blob = new Blob([data.content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${partNumber}_${activeOp}_${controllerId}.${ext}`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-bold text-white">
              Export Controller NC Program & Process Sheet ({activeOp})
            </h2>
            <p className="text-xs text-slate-400">
              Select target CNC controller post-processor for {partNumber}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="block text-xs text-slate-300">
          Target CNC Controller
          <select
            value={controllerId}
            onChange={(e) => setControllerId(e.target.value as ControllerFamily)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-cyan-300"
          >
            {CONTROLLERS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (.{c.fileExtension})
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void generateExport('gcode', true)}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 transition"
          >
            <Code2 className="h-3.5 w-3.5" /> Download Controller NC
          </button>
          <button
            onClick={() => void generateExport('csv', true)}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Download Process Sheet (.csv)
          </button>
          <button
            onClick={() => void generateExport('gcode', false)}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
          >
            <Download className="h-3.5 w-3.5" /> Preview NC Code
          </button>
        </div>

        {loading && (
          <div className="flex items-center gap-2 text-xs text-cyan-300">
            <Loader2 className="h-4 w-4 animate-spin" /> Generating controller output...
          </div>
        )}

        {previewText && (
          <div className="flex-1 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3">
            <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">
              Preview ({previewFormat.toUpperCase()} — {controllerId})
            </div>
            <pre className="font-mono text-[11px] leading-relaxed text-slate-200 whitespace-pre">
              {previewText}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
