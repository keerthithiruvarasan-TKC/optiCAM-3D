'use client';

import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileUp,
  FlaskConical,
  Loader2,
  Wrench,
} from 'lucide-react';
import {
  OperationSeq,
  StepParseDiagnostics,
  ToolDefinition,
} from '@/lib/cam/types';
import { OcctParsedMesh, parseStepBufferWithOcct } from '@/lib/client/occtLoader';

interface ToolPanelProps {
  tools: ToolDefinition[];
  activeOp: OperationSeq | 'ALL';
  selectedToolId: string;
  onSelectTool: (id: string) => void;
  onImportTool: (tool: ToolDefinition, mesh?: OcctParsedMesh | null) => void;
  onUpdateTool: (tool: ToolDefinition) => void;
}

export function ToolPanel({
  tools,
  activeOp,
  selectedToolId,
  onSelectTool,
  onImportTool,
  onUpdateTool,
}: ToolPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [sampleId, setSampleId] = useState('op30-t1');
  const [diagnostics, setDiagnostics] = useState<StepParseDiagnostics | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredTools = tools.filter(
    (t) => activeOp === 'ALL' || !t.opSeq || t.opSeq === 'ALL' || t.opSeq === activeOp
  );

  const selectedTool =
    tools.find((t) => t.id === selectedToolId) ?? filteredTools[0] ?? tools[0];

  const handleProcessStepFile = async (fileName: string, buffer: ArrayBuffer) => {
    setIsParsing(true);
    setErrorMsg(null);
    try {
      // 1. Try OpenCASCADE WASM in browser for exact B-Rep mesh + radial bins
      const occtMesh = await parseStepBufferWithOcct(buffer);
      const decoder = new TextDecoder('utf-8', { fatal: false });
      const textPreview = decoder.decode(buffer.slice(0, Math.min(buffer.byteLength, 2_500_000)));

      const payload =
        occtMesh && occtMesh.bins.length >= 6
          ? {
              fileName,
              headerText: textPreview.slice(0, 60000),
              meshProfileBins: occtMesh.bins,
              boundingBox: occtMesh.boundingBox,
            }
          : {
              fileName,
              stepContent: decoder.decode(buffer),
            };

      const res = await fetch('/api/step/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'STEP import failed');
      }

      const importedTool: ToolDefinition = {
        ...data.tool,
        opSeq: activeOp === 'ALL' ? 'ALL' : activeOp,
      };
      setDiagnostics(data.diagnostics);
      onImportTool(importedTool, occtMesh);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import STEP file');
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileChange = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    const buffer = await file.arrayBuffer();
    await handleProcessStepFile(file.name, buffer);
  };

  const handleTestSampleStep = async () => {
    setIsParsing(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/step/sample/${sampleId}`);
      if (!res.ok) throw new Error('Failed to fetch sample STEP');
      const buffer = await res.arrayBuffer();
      const targetTool = tools.find((t) => t.id === sampleId);
      const name = `${targetTool?.name ?? sampleId}.step`;
      await handleProcessStepFile(name, buffer);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sample STEP test failed');
      setIsParsing(false);
    }
  };

  // Build 2D Profile SVG coordinates
  const renderProfileSvg = (tool: ToolDefinition) => {
    const pts = tool.profile.length > 1 ? tool.profile : [
      { z: 0, r: tool.diameterMm / 2 },
      { z: tool.fluteLengthMm, r: tool.diameterMm / 2 },
      { z: tool.overallLengthMm, r: tool.shankDiameterMm / 2 },
    ];
    const maxZ = Math.max(20, ...pts.map((p) => p.z));
    const maxR = Math.max(3, ...pts.map((p) => p.r));
    const W = 250;
    const H = 96;
    const padX = 14;
    const padY = 10;

    const mapZ = (z: number) => padX + (z / maxZ) * (W - padX * 2);
    const mapR = (r: number, sign: 1 | -1) =>
      H / 2 + sign * ((r / maxR) * (H / 2 - padY));

    const topPts = pts.map((p) => `${mapZ(p.z).toFixed(1)},${mapR(p.r, -1).toFixed(1)}`);
    const botPts = [...pts].reverse().map((p) => `${mapZ(p.z).toFixed(1)},${mapR(p.r, 1).toFixed(1)}`);
    const poly = [...topPts, ...botPts].join(' ');

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-24 rounded-lg bg-slate-950 border border-slate-800">
        <line x1={padX} y1={H / 2} x2={W - padX} y2={H / 2} stroke="#334155" strokeDasharray="3 3" strokeWidth={1} />
        <polygon points={poly} fill="rgba(56,189,248,0.22)" stroke="#38bdf8" strokeWidth={1.5} />
        <text x={8} y={14} fill="#94a3b8" fontSize="8" fontFamily="monospace">
          TIP Z=0
        </text>
        <text x={W - 58} y={14} fill="#94a3b8" fontSize="8" fontFamily="monospace">
          OAL {tool.overallLengthMm}mm
        </text>
        <text x={8} y={H - 6} fill="#38bdf8" fontSize="8" fontFamily="monospace">
          Dc Ø{tool.diameterMm} | Ds Ø{tool.shankDiameterMm}
        </text>
      </svg>
    );
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      {/* STEP Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void handleFileChange(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer rounded-xl border-2 border-dashed p-3 text-center transition ${
          isDragging
            ? 'border-cyan-400 bg-cyan-500/10'
            : 'border-slate-700 bg-slate-900/60 hover:border-cyan-500/60 hover:bg-slate-900'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".step,.stp,.STEP,.STP"
          className="hidden"
          onChange={(e) => void handleFileChange(e.target.files)}
        />
        <div className="flex flex-col items-center gap-1">
          {isParsing ? (
            <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
          ) : (
            <FileUp className="h-5 w-5 text-cyan-400" />
          )}
          <span className="text-xs font-semibold text-slate-200">
            {isParsing ? 'Parsing STEP Geometry...' : 'Import Tool .STEP / .STP File'}
          </span>
          <span className="text-[10px] text-slate-400">
            Auto-extracts Dc, Corner R / Tip Angle, Flute Length, Shank & 3D Mesh
          </span>
        </div>
      </div>

      {/* Round-Trip STEP Test Bar */}
      <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 p-2">
        <select
          value={sampleId}
          onChange={(e) => setSampleId(e.target.value)}
          className="flex-1 rounded bg-slate-950 px-2 py-1 text-[11px] text-slate-200 border border-slate-800 focus:outline-none"
        >
          {tools.slice(0, 12).map((t) => (
            <option key={t.id} value={t.id}>
              {t.toolNumber}: {t.name}
            </option>
          ))}
        </select>
        <button
          onClick={() => void handleTestSampleStep()}
          disabled={isParsing}
          className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-slate-700 transition"
          title="Generates a real ISO-10303-21 .STEP file and runs it through the STEP importer"
        >
          <FlaskConical className="h-3 w-3" /> Test STEP
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
          {errorMsg}
        </div>
      )}

      {diagnostics && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-[10px] text-emerald-200">
          <div className="flex items-center gap-1 font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>Imported {diagnostics.fileName}</span>
          </div>
          <div className="mt-0.5 text-emerald-300/80 font-mono">
            Method: {diagnostics.sourceMethod} | Axis: {diagnostics.detectedAxis} | Entities:{' '}
            {diagnostics.entityCount}
          </div>
        </div>
      )}

      {/* Selected Tool Profile & Specs */}
      {selectedTool && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Wrench className="h-3.5 w-3.5 text-cyan-400" />
              <span className="text-xs font-bold text-slate-100 truncate max-w-[175px]">
                {selectedTool.name}
              </span>
            </div>
            <a
              href={`/api/step/sample/${selectedTool.id}`}
              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-cyan-300 hover:bg-slate-700"
              title="Download this tool as ISO-10303-21 .STEP"
            >
              <Download className="h-2.5 w-2.5" /> .STEP
            </a>
          </div>

          {renderProfileSvg(selectedTool)}

          <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono text-[10px] tabular-nums">
            <div className="rounded bg-slate-950 px-2 py-1 border border-slate-800/80">
              <div className="text-slate-500">Dia (Dc)</div>
              <div className="font-bold text-slate-100">Ø{selectedTool.diameterMm} mm</div>
            </div>
            <div className="rounded bg-slate-950 px-2 py-1 border border-slate-800/80">
              <div className="text-slate-500">
                {selectedTool.tipAngleDeg ? 'Tip Angle' : 'Corner R'}
              </div>
              <div className="font-bold text-slate-100">
                {selectedTool.tipAngleDeg
                  ? `${selectedTool.tipAngleDeg}°`
                  : `R${selectedTool.cornerRadiusMm}`}
              </div>
            </div>
            <div className="rounded bg-slate-950 px-2 py-1 border border-slate-800/80">
              <div className="text-slate-500">Flute / OAL</div>
              <div className="font-bold text-slate-100">
                {selectedTool.fluteLengthMm} / {selectedTool.overallLengthMm}
              </div>
            </div>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px]">
            <label className="flex flex-col gap-0.5 text-slate-400">
              <span>Flutes (z)</span>
              <input
                type="number"
                min={1}
                max={12}
                value={selectedTool.flutes}
                onChange={(e) =>
                  onUpdateTool({
                    ...selectedTool,
                    flutes: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-slate-400">
              <span>Tool Cost (₹)</span>
              <input
                type="number"
                min={100}
                step={100}
                value={selectedTool.toolCostINR}
                onChange={(e) =>
                  onUpdateTool({
                    ...selectedTool,
                    toolCostINR: Math.max(100, Number(e.target.value) || 1000),
                  })
                }
                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
              />
            </label>
          </div>
          <div className="mt-1.5 text-[10px] text-slate-400 truncate">
            Holder: <span className="text-slate-300">{selectedTool.holder}</span>
          </div>
        </div>
      )}

      {/* Tool Library List */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
          <span>Tool Magazine ({filteredTools.length})</span>
          <span>{activeOp}</span>
        </div>
        <div className="flex flex-col gap-1">
          {filteredTools.map((tool) => {
            const active = selectedTool?.id === tool.id;
            return (
              <button
                key={tool.id}
                onClick={() => onSelectTool(tool.id)}
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                  active
                    ? 'border-cyan-500/70 bg-cyan-500/10 text-white'
                    : 'border-slate-800/80 bg-slate-900/50 text-slate-300 hover:bg-slate-900'
                }`}
              >
                <div className="min-w-0 flex-1 pr-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] font-bold text-cyan-400">
                      {tool.toolNumber}
                    </span>
                    {tool.stepSource === 'imported_step' && (
                      <span className="rounded bg-emerald-500/20 px-1 text-[9px] font-bold text-emerald-300">
                        STEP
                      </span>
                    )}
                    <span className="truncate text-[11px] font-medium">{tool.name}</span>
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    Ø{tool.diameterMm}mm · z={tool.flutes} · {tool.category.replace('_', ' ')}
                  </div>
                </div>
                {tool.opSeq && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
                    {tool.opSeq}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
