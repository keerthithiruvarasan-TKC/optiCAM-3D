'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Calculator,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import { buildToolMeshFromDefinition } from '@/components/CamViewport3D';
import { parseDxf2DTool, parseStlMesh } from '@/lib/cam/cadParsers';
import { estimateToolCostAndEdges } from '@/lib/cam/costEstimator';
import { buildToolProfile } from '@/lib/cam/stepGenerator';
import { extractProfileFromVertices } from '@/lib/cam/stepParser';
import {
  AiUserSession,
  OperationResult,
  OperationSeq,
  ToolCategory,
  ToolDefinition,
} from '@/lib/cam/types';
import { OcctParsedMesh, parseStepBufferWithOcct } from '@/lib/client/occtLoader';

interface ToolListViewerProps {
  tools: ToolDefinition[];
  operations: OperationResult[];
  stepMeshes: Record<string, OcctParsedMesh>;
  currency: 'INR' | 'USD';
  inrPerUsd: number;
  aiSession: AiUserSession;
  onAddOrUpdateTool: (tool: ToolDefinition, mesh?: OcctParsedMesh | null) => void;
  onDeleteTool: (id: string) => void;
  onBulkReplaceTools: (tools: ToolDefinition[]) => void;
}

const TOOL_CATEGORIES: ToolCategory[] = [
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

export function ToolListViewer({
  tools,
  operations,
  stepMeshes,
  currency,
  inrPerUsd,
  aiSession,
  onAddOrUpdateTool,
  onDeleteTool,
  onBulkReplaceTools,
}: ToolListViewerProps) {
  const [selectedId, setSelectedId] = useState<string>(tools[0]?.id ?? '');
  const [inspectorTab, setInspectorTab] = useState<'3d' | '2d' | 'pdf' | 'edit'>('3d');
  const [searchQuery, setSearchQuery] = useState('');
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [busyMsg, setBusyMsg] = useState<string | null>(null);

  const canvas3dRef = useRef<HTMLDivElement | null>(null);
  const file3dRef = useRef<HTMLInputElement | null>(null);
  const file2dRef = useRef<HTMLInputElement | null>(null);
  const filePdfRef = useRef<HTMLInputElement | null>(null);
  const fileCsvRef = useRef<HTMLInputElement | null>(null);

  const selectedTool =
    tools.find((t) => t.id === selectedId) ?? tools[0] ?? null;

  const filteredTools = tools.filter((t) => {
    const matchesSearch =
      !searchQuery ||
      t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.toolNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.holder.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCat = catFilter === 'ALL' || t.category === catFilter;
    return matchesSearch && matchesCat;
  });

  // Dedicated 3D Tool + Holder Interactive Viewer
  useEffect(() => {
    if (inspectorTab !== '3d' || !selectedTool || !canvas3dRef.current) return;
    const container = canvas3dRef.current;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x030712);

    const camera = new THREE.PerspectiveCamera(
      38,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.5,
      1200
    );
    const oal = Math.max(40, selectedTool.overallLengthMm || 60);
    camera.position.set(oal * 1.4, oal * 0.7, oal * 1.5);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, oal * 0.55, 0);
    controls.update();

    scene.add(new THREE.AmbientLight(0xe2e8f0, 0.9));
    const d1 = new THREE.DirectionalLight(0xffffff, 1.4);
    d1.position.set(80, 140, 100);
    scene.add(d1);
    const d2 = new THREE.DirectionalLight(0x38bdf8, 0.7);
    d2.position.set(-90, 40, -80);
    scene.add(d2);

    const grid = new THREE.GridHelper(120, 12, 0x1e293b, 0x0f172a);
    scene.add(grid);

    const toolGroup = buildToolMeshFromDefinition(
      selectedTool,
      stepMeshes[selectedTool.id]
    );
    scene.add(toolGroup);

    const ro = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      toolGroup.rotation.y += 0.012;
      controls.update();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [inspectorTab, selectedTool, stepMeshes]);

  const fmtMoney = (inr: number) =>
    currency === 'INR'
      ? `₹${inr.toFixed(0)}`
      : `$${(inr / Math.max(1, inrPerUsd)).toFixed(2)}`;

  const handleCreateManualTool = () => {
    const idx = tools.length + 1;
    const est = estimateToolCostAndEdges({
      category: 'bullnose',
      diameterMm: 8,
      overallLengthMm: 63,
      flutes: 4,
      grade: 'PVD AlTiN Carbide',
    });
    const base: Omit<ToolDefinition, 'profile'> = {
      id: `manual-${Date.now().toString(36)}`,
      opSeq: 'ALL',
      toolNumber: `T${String(idx).padStart(2, '0')}`,
      name: `Ø8R0.5 Custom Carbide Bullnose #${idx}`,
      category: 'bullnose',
      diameterMm: 8,
      cornerRadiusMm: 0.5,
      fluteLengthMm: 19,
      shankDiameterMm: 8,
      overallLengthMm: 63,
      flutes: 4,
      leadAngleDeg: 90,
      holder: 'HSK-A63 Hydraulic Chuck D12',
      grade: 'PVD AlTiN Carbide',
      toolCostINR: est.toolCostINR,
      costMode: 'assumed',
      edgesPerTool: est.edgesPerTool,
      stepSource: 'manual_entry',
    };
    const created: ToolDefinition = {
      ...base,
      profile: buildToolProfile(base),
    };
    onAddOrUpdateTool(created);
    setSelectedId(created.id);
    setInspectorTab('edit');
  };

  // Upload 3D Tool (.STEP / .STP / .STL)
  const handleUpload3DTool = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setBusyMsg(`Importing 3D tool ${file.name}...`);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const buf = await file.arrayBuffer();

      if (ext === 'stl') {
        const stl = parseStlMesh(buf);
        const prof = extractProfileFromVertices(stl.positions, 48);
        const dc = Number(stl.partBounds.widthY.toFixed(2));
        const oal = Number(stl.partBounds.lengthX.toFixed(2));
        const est = estimateToolCostAndEdges({
          category: 'endmill',
          diameterMm: dc,
          overallLengthMm: oal,
          flutes: 4,
          grade: 'PVD AlTiN',
        });
        const newTool: ToolDefinition = {
          id: `stl-tool-${Date.now().toString(36)}`,
          opSeq: 'ALL',
          toolNumber: `T${String(tools.length + 1).padStart(2, '0')}`,
          name: file.name.replace(/\.stl$/i, ''),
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
        setSelectedId(newTool.id);
        setInspectorTab('3d');
      } else {
        const occt = await parseStepBufferWithOcct(buf);
        const decoder = new TextDecoder('utf-8', { fatal: false });
        const payload =
          occt && occt.bins.length >= 6
            ? {
                fileName: file.name,
                headerText: decoder.decode(buf.slice(0, 60000)),
                meshProfileBins: occt.bins,
                boundingBox: occt.boundingBox,
              }
            : { fileName: file.name, stepContent: decoder.decode(buf) };

        const res = await fetch('/api/step/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (res.ok && data.tool) {
          onAddOrUpdateTool(data.tool, occt);
          setSelectedId(data.tool.id);
          setInspectorTab('3d');
        }
      }
    } finally {
      setBusyMsg(null);
    }
  };

  // Upload 2D Tool Drawing (.DXF / .SVG / .PNG / .JPG) onto selected tool
  const handleUpload2D = async (files: FileList | null) => {
    if (!files || files.length === 0 || !selectedTool) return;
    const file = files[0];
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext === 'dxf') {
      const text = await file.text();
      const parsed = parseDxf2DTool(text);
      const updatedBase = {
        ...selectedTool,
        diameterMm:
          parsed.polylines.length > 0 ? parsed.estimatedDiameterMm : selectedTool.diameterMm,
        overallLengthMm:
          parsed.polylines.length > 0 ? parsed.estimatedOalMm : selectedTool.overallLengthMm,
        drawing2D: {
          fileName: file.name,
          format: 'dxf' as const,
          dxfPolylines: parsed.polylines,
          estimatedWidthMm: parsed.estimatedDiameterMm,
          estimatedHeightMm: parsed.estimatedOalMm,
        },
      };
      onAddOrUpdateTool({
        ...updatedBase,
        profile: buildToolProfile(updatedBase),
      });
      setInspectorTab('2d');
    } else {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve) => {
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      onAddOrUpdateTool({
        ...selectedTool,
        drawing2D: {
          fileName: file.name,
          format: ext === 'svg' ? 'svg' : 'image',
          dataUrl,
        },
      });
      setInspectorTab('2d');
    }
  };

  // Upload PDF Tool Drawing onto selected tool (+ optional Gemini AI Vision extraction)
  const handleUploadPdf = async (files: FileList | null) => {
    if (!files || files.length === 0 || !selectedTool) return;
    const file = files[0];
    const reader = new FileReader();
    const dataUrl = await new Promise<string>((resolve) => {
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    onAddOrUpdateTool({
      ...selectedTool,
      drawingPdf: {
        fileName: file.name,
        mimeType: file.type || 'application/pdf',
        dataUrl,
      },
    });
    setInspectorTab('pdf');
  };

  const handleExtractFromPdfWithGemini = async () => {
    const doc = selectedTool?.drawingPdf ?? selectedTool?.drawing2D;
    const dataUrl = doc?.dataUrl;
    if (!selectedTool || !dataUrl) return;
    setBusyMsg('Extracting tool dimensions via Gemini Vision...');
    try {
      const res = await fetch('/api/ai/strategize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'extract_tool',
          tier: aiSession.tier,
          apiKey: aiSession.apiKey,
          preferredModel: aiSession.preferredModel,
          attachmentDataUrl: dataUrl,
          attachmentMimeType:
            selectedTool.drawingPdf?.mimeType || 'image/png',
        }),
      });
      const data = await res.json();
      if (res.ok && data.extractedTool) {
        const ex = data.extractedTool;
        const nextBase: ToolDefinition = {
          ...selectedTool,
          name: ex.name || selectedTool.name,
          category: ex.category || selectedTool.category,
          diameterMm: Number(ex.diameterMm) || selectedTool.diameterMm,
          cornerRadiusMm: Number(ex.cornerRadiusMm) || 0,
          tipAngleDeg: ex.tipAngleDeg ? Number(ex.tipAngleDeg) : undefined,
          fluteLengthMm: Number(ex.fluteLengthMm) || selectedTool.fluteLengthMm,
          shankDiameterMm: Number(ex.shankDiameterMm) || selectedTool.shankDiameterMm,
          overallLengthMm: Number(ex.overallLengthMm) || selectedTool.overallLengthMm,
          flutes: Number(ex.flutes) || selectedTool.flutes,
        };
        onAddOrUpdateTool({
          ...nextBase,
          profile: buildToolProfile(nextBase),
        });
      } else {
        alert(data.error || 'Could not extract tool specs');
      }
    } finally {
      setBusyMsg(null);
    }
  };

  // CSV Tool List Import
  const handleCsvImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const text = await files[0].text();
    const rows = text.split(/\r?\n/).filter((r) => r.trim().length > 0);
    const imported: ToolDefinition[] = [];
    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      if (cols.length < 4) continue;
      const dia = Number(cols[2]) || 10;
      const oal = Number(cols[6]) || dia * 6;
      const cat = (TOOL_CATEGORIES.includes(cols[3] as ToolCategory)
        ? cols[3]
        : 'endmill') as ToolCategory;
      const est = estimateToolCostAndEdges({
        category: cat,
        diameterMm: dia,
        overallLengthMm: oal,
        flutes: Number(cols[7]) || 4,
        grade: 'PVD AlTiN',
      });
      const base: Omit<ToolDefinition, 'profile'> = {
        id: `csv-tool-${Date.now().toString(36)}-${i}`,
        opSeq: 'ALL',
        toolNumber: cols[0] || `T${i}`,
        name: cols[1] || `Imported Tool ${i}`,
        category: cat,
        diameterMm: dia,
        cornerRadiusMm: Number(cols[4]) || 0,
        fluteLengthMm: Number(cols[5]) || dia * 2,
        shankDiameterMm: dia,
        overallLengthMm: oal,
        flutes: Number(cols[7]) || 4,
        leadAngleDeg: cat === 'high_feed' ? 17 : 90,
        holder: cols[8] || 'HSK-A63',
        grade: 'PVD AlTiN',
        toolCostINR: Number(cols[9]) || est.toolCostINR,
        costMode: cols[9] ? 'manual' : 'assumed',
        edgesPerTool: est.edgesPerTool,
        stepSource: 'manual_entry',
      };
      imported.push({ ...base, profile: buildToolProfile(base) });
    }
    if (imported.length > 0) {
      onBulkReplaceTools([...imported, ...tools]);
      setSelectedId(imported[0].id);
    }
  };

  const handleExportToolCsv = () => {
    const header =
      'ToolNumber,Description,DiameterMm,Category,CornerRadiusMm,FluteLengthMm,OverallLengthMm,Flutes,Holder,ToolCostINR,CostMode';
    const rows = tools.map((t) =>
      [
        t.toolNumber,
        `"${t.name.replace(/"/g, '""')}"`,
        t.diameterMm,
        t.category,
        t.cornerRadiusMm,
        t.fluteLengthMm,
        t.overallLengthMm,
        t.flutes,
        `"${t.holder}"`,
        t.toolCostINR,
        t.costMode ?? 'manual',
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'OptiCAM_Tool_List.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAutoAssumeAllToolCosts = () => {
    const updated = tools.map((t) => {
      const est = estimateToolCostAndEdges(t);
      return {
        ...t,
        toolCostINR: est.toolCostINR,
        edgesPerTool: est.edgesPerTool,
        costMode: 'assumed' as const,
      };
    });
    onBulkReplaceTools(updated);
  };

  const render2DBlueprint = (tool: ToolDefinition) => {
    // If DXF polylines attached, render DXF CAD view alongside parametric blueprint
    const pts = tool.profile.length > 1 ? tool.profile : buildToolProfile(tool);
    const maxZ = Math.max(25, ...pts.map((p) => p.z));
    const maxR = Math.max(4, ...pts.map((p) => p.r));
    const W = 520;
    const H = 220;
    const padX = 48;
    const padY = 38;

    const mapZ = (z: number) => padX + (z / maxZ) * (W - padX * 2);
    const mapR = (r: number, sign: 1 | -1) =>
      H / 2 + sign * ((r / maxR) * (H / 2 - padY));

    const topPts = pts.map((p) => `${mapZ(p.z).toFixed(1)},${mapR(p.r, -1).toFixed(1)}`);
    const botPts = [...pts]
      .reverse()
      .map((p) => `${mapZ(p.z).toFixed(1)},${mapR(p.r, 1).toFixed(1)}`);
    const poly = [...topPts, ...botPts].join(' ');
    const fluteX = mapZ(Math.min(maxZ, tool.fluteLengthMm));

    return (
      <div className="space-y-3">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full rounded-xl border border-slate-800 bg-[#040d1a]"
        >
          {/* Blueprint Grid */}
          {[0.2, 0.4, 0.6, 0.8].map((g) => (
            <line
              key={g}
              x1={W * g}
              y1={0}
              x2={W * g}
              y2={H}
              stroke="#0f172a"
              strokeWidth={1}
            />
          ))}
          {/* Centerline */}
          <line
            x1={16}
            y1={H / 2}
            x2={W - 16}
            y2={H / 2}
            stroke="#38bdf8"
            strokeDasharray="8 4 2 4"
            strokeWidth={0.9}
            opacity={0.6}
          />
          {/* Tool Silhouette */}
          <polygon
            points={poly}
            fill="rgba(34,211,238,0.16)"
            stroke="#22d3ee"
            strokeWidth={1.8}
          />
          {/* Flute Length Dimension Line */}
          <line
            x1={padX}
            y1={H - 16}
            x2={fluteX}
            y2={H - 16}
            stroke="#fbbf24"
            strokeWidth={1.2}
          />
          <text
            x={(padX + fluteX) / 2 - 22}
            y={H - 5}
            fill="#fbbf24"
            fontSize="9"
            fontFamily="monospace"
          >
            Lc = {tool.fluteLengthMm} mm
          </text>
          {/* OAL Dimension Line */}
          <line
            x1={padX}
            y1={16}
            x2={W - padX}
            y2={16}
            stroke="#94a3b8"
            strokeWidth={1.2}
          />
          <text
            x={W / 2 - 36}
            y={12}
            fill="#e2e8f0"
            fontSize="10"
            fontFamily="monospace"
          >
            OAL = {tool.overallLengthMm} mm
          </text>
          {/* Cutting & Shank Labels */}
          <text x={12} y={H / 2 - 6} fill="#22d3ee" fontSize="10" fontFamily="monospace">
            Ø{tool.diameterMm}
          </text>
          <text x={W - 44} y={H / 2 - 6} fill="#94a3b8" fontSize="10" fontFamily="monospace">
            Ø{tool.shankDiameterMm}
          </text>
        </svg>

        {tool.drawing2D?.dxfPolylines && tool.drawing2D.dxfPolylines.length > 0 && (
          <div className="rounded-xl border border-cyan-500/30 bg-slate-950 p-3">
            <div className="mb-1 text-[10px] font-bold uppercase text-cyan-300">
              Imported 2D DXF Vector Overlay ({tool.drawing2D.fileName})
            </div>
            <div className="text-[11px] text-slate-400 font-mono">
              {tool.drawing2D.dxfPolylines.length} CAD entities parsed · Est. Ø
              {tool.drawing2D.estimatedWidthMm} × {tool.drawing2D.estimatedHeightMm} mm
            </div>
          </div>
        )}

        {tool.drawing2D?.dataUrl && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2">
            <div className="mb-1 text-[10px] text-slate-400">{tool.drawing2D.fileName}</div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={tool.drawing2D.dataUrl}
              alt={tool.name}
              className="max-h-52 mx-auto object-contain rounded"
            />
          </div>
        )}
      </div>
    );
  };

  // Compute per-tool utilization in current setup
  const usageMap = new Map<string, { ops: number; cutSec: number }>();
  for (const op of operations) {
    const prev = usageMap.get(op.toolId) ?? { ops: 0, cutSec: 0 };
    usageMap.set(op.toolId, {
      ops: prev.ops + 1,
      cutSec: prev.cutSec + op.cuttingTimeSec + op.rampTimeSec,
    });
  }

  return (
    <div className="flex h-full w-full flex-col lg:flex-row gap-3 p-3 overflow-hidden bg-slate-950">
      {/* Hidden File Inputs */}
      <input
        ref={file3dRef}
        type="file"
        accept=".step,.stp,.stl"
        className="hidden"
        onChange={(e) => void handleUpload3DTool(e.target.files)}
      />
      <input
        ref={file2dRef}
        type="file"
        accept=".dxf,.svg,.png,.jpg,.jpeg"
        className="hidden"
        onChange={(e) => void handleUpload2D(e.target.files)}
      />
      <input
        ref={filePdfRef}
        type="file"
        accept=".pdf,image/*"
        className="hidden"
        onChange={(e) => void handleUploadPdf(e.target.files)}
      />
      <input
        ref={fileCsvRef}
        type="file"
        accept=".csv,.txt"
        className="hidden"
        onChange={(e) => void handleCsvImport(e.target.files)}
      />

      {/* Left: Master Engineering Tool Magazine Table */}
      <div className="flex flex-1 flex-col rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden min-h-0">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-cyan-400" />
            <span className="text-xs font-bold text-white">
              Master Tool List ({filteredTools.length} / {tools.length})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={handleCreateManualTool}
              className="flex items-center gap-1 rounded-lg bg-cyan-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-cyan-400 transition"
            >
              <Plus className="h-3.5 w-3.5" /> Manual Tool
            </button>
            <button
              onClick={() => file3dRef.current?.click()}
              className="flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/25"
            >
              <FileUp className="h-3.5 w-3.5" /> + 3D STEP/STL
            </button>
            <button
              onClick={() => fileCsvRef.current?.click()}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> Import CSV
            </button>
            <button
              onClick={handleExportToolCsv}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5 text-cyan-400" /> Export CSV
            </button>
            <button
              onClick={handleAutoAssumeAllToolCosts}
              className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25"
              title="Automatically estimate realistic tool purchase costs & edge counts for all tools based on diameter, length, and category"
            >
              <Calculator className="h-3.5 w-3.5" /> Auto-Assume Costs
            </button>
          </div>
        </div>

        {/* Search & Filter Strip */}
        <div className="flex items-center gap-2 border-b border-slate-800 bg-slate-950/60 px-3 py-2 text-xs">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tool number, description, or holder..."
              className="w-full rounded-lg border border-slate-800 bg-slate-900 pl-8 pr-3 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-200"
          >
            <option value="ALL">All Categories</option>
            {TOOL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c.replace('_', ' ')}
              </option>
            ))}
          </select>
        </div>

        {busyMsg && (
          <div className="flex items-center gap-2 bg-cyan-500/15 px-3 py-1.5 text-xs text-cyan-300 border-b border-cyan-500/30">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {busyMsg}
          </div>
        )}

        {/* Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left font-mono text-[11px] tabular-nums">
            <thead className="sticky top-0 bg-slate-900 text-slate-400 border-b border-slate-800 text-[10px] uppercase">
              <tr>
                <th className="py-2 pl-3 pr-2">T#</th>
                <th className="py-2 pr-2">Tool Description</th>
                <th className="py-2 pr-2">ØDc</th>
                <th className="py-2 pr-2">R / Tip°</th>
                <th className="py-2 pr-2">Lc / OAL</th>
                <th className="py-2 pr-2">z</th>
                <th className="py-2 pr-2">Cost ({currency})</th>
                <th className="py-2 pr-2">CAD/PDF</th>
                <th className="py-2 pr-3 text-right">Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredTools.map((t) => {
                const isSel = selectedTool?.id === t.id;
                const use = usageMap.get(t.id);
                return (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedId(t.id)}
                    className={`cursor-pointer transition ${
                      isSel ? 'bg-cyan-500/15 text-white' : 'hover:bg-slate-800/60 text-slate-300'
                    }`}
                  >
                    <td className="py-1.5 pl-3 pr-2 font-bold text-cyan-400">{t.toolNumber}</td>
                    <td className="py-1.5 pr-2 font-sans font-medium truncate max-w-[190px]">
                      {t.name}
                    </td>
                    <td className="py-1.5 pr-2">Ø{t.diameterMm}</td>
                    <td className="py-1.5 pr-2">
                      {t.tipAngleDeg ? `${t.tipAngleDeg}°` : `R${t.cornerRadiusMm}`}
                    </td>
                    <td className="py-1.5 pr-2">
                      {t.fluteLengthMm}/{t.overallLengthMm}
                    </td>
                    <td className="py-1.5 pr-2">{t.flutes}</td>
                    <td className="py-1.5 pr-2">
                      <span className="text-emerald-300">{fmtMoney(t.toolCostINR)}</span>
                      {t.costMode === 'assumed' && (
                        <span className="ml-1 rounded bg-amber-500/20 px-1 text-[8px] text-amber-300">
                          AUTO
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 pr-2 space-x-1">
                      <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] text-cyan-300">
                        3D
                      </span>
                      {t.drawing2D && (
                        <span className="rounded bg-indigo-500/20 px-1 py-0.5 text-[9px] text-indigo-300">
                          2D
                        </span>
                      )}
                      {t.drawingPdf && (
                        <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[9px] text-rose-300">
                          PDF
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 pr-3 text-right">
                      {use ? (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] text-emerald-300">
                          {use.ops} op · {use.cutSec.toFixed(0)}s
                        </span>
                      ) : (
                        <span className="text-[9px] text-slate-500">Standby</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right: Quad-Tab Comprehensive Tool Inspector (3D / 2D DXF / PDF / Manual Spec Editor) */}
      {selectedTool && (
        <div className="flex w-full lg:w-[470px] shrink-0 flex-col rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">{selectedTool.name}</div>
              <div className="text-[10px] font-mono text-slate-400">
                {selectedTool.toolNumber} · {selectedTool.holder}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <a
                href={`/api/step/sample/${selectedTool.id}`}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-cyan-300 hover:bg-slate-700"
              >
                .STEP
              </a>
              <button
                onClick={() => onDeleteTool(selectedTool.id)}
                className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                title="Delete Tool"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Inspector Sub-Tabs */}
          <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950 p-1 text-[11px] font-semibold">
            <button
              onClick={() => setInspectorTab('3d')}
              className={`rounded py-1 ${
                inspectorTab === '3d' ? 'bg-slate-800 text-cyan-300' : 'text-slate-400'
              }`}
            >
              3D Model
            </button>
            <button
              onClick={() => setInspectorTab('2d')}
              className={`rounded py-1 ${
                inspectorTab === '2d' ? 'bg-slate-800 text-cyan-300' : 'text-slate-400'
              }`}
            >
              2D / DXF
            </button>
            <button
              onClick={() => setInspectorTab('pdf')}
              className={`rounded py-1 ${
                inspectorTab === 'pdf' ? 'bg-slate-800 text-cyan-300' : 'text-slate-400'
              }`}
            >
              PDF Dwg
            </button>
            <button
              onClick={() => setInspectorTab('edit')}
              className={`rounded py-1 ${
                inspectorTab === 'edit' ? 'bg-slate-800 text-emerald-300' : 'text-slate-400'
              }`}
            >
              Manual Edit
            </button>
          </div>

          {/* Inspector Content */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {inspectorTab === '3d' && (
              <div className="space-y-2.5">
                <div
                  ref={canvas3dRef}
                  className="h-72 w-full rounded-xl border border-slate-800 bg-slate-950 overflow-hidden cursor-grab active:cursor-grabbing"
                />
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">
                    Orbit with mouse · Showing cutter + {selectedTool.holder}
                  </span>
                  <button
                    onClick={() => file3dRef.current?.click()}
                    className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[10px] font-semibold text-cyan-300"
                  >
                    Replace 3D (.STEP/.STL)
                  </button>
                </div>
              </div>
            )}

            {inspectorTab === '2d' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200">
                    2D Engineering Blueprint & CAD Profile
                  </span>
                  <button
                    onClick={() => file2dRef.current?.click()}
                    className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-1 text-[10px] font-semibold text-cyan-300"
                  >
                    <FileUp className="h-3 w-3" /> Attach 2D (.DXF / .SVG / .PNG)
                  </button>
                </div>
                {render2DBlueprint(selectedTool)}
              </div>
            )}

            {inspectorTab === 'pdf' && (
              <div className="space-y-2.5 h-full flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-xs font-bold text-slate-200 flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5 text-rose-400" />
                    Vendor PDF / Form-Tool Drawing
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => filePdfRef.current?.click()}
                      className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      <FileUp className="h-3 w-3" /> Upload PDF/Image
                    </button>
                    {selectedTool.drawingPdf && (
                      <button
                        onClick={() => void handleExtractFromPdfWithGemini()}
                        className="flex items-center gap-1 rounded bg-gradient-to-r from-violet-500 to-cyan-500 px-2 py-1 text-[10px] font-bold text-slate-950"
                      >
                        <Sparkles className="h-3 w-3" /> AI Extract Specs
                      </button>
                    )}
                  </div>
                </div>

                {selectedTool.drawingPdf ? (
                  selectedTool.drawingPdf.mimeType.startsWith('image/') ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={selectedTool.drawingPdf.dataUrl}
                      alt={selectedTool.drawingPdf.fileName}
                      className="max-h-80 w-full object-contain rounded-xl border border-slate-800 bg-slate-950"
                    />
                  ) : (
                    <iframe
                      src={selectedTool.drawingPdf.dataUrl}
                      title={selectedTool.drawingPdf.fileName}
                      className="h-80 w-full rounded-xl border border-slate-800 bg-slate-950"
                    />
                  )
                ) : (
                  <div
                    onClick={() => filePdfRef.current?.click()}
                    className="cursor-pointer rounded-xl border-2 border-dashed border-slate-800 bg-slate-950/60 p-8 text-center text-xs text-slate-400 hover:border-cyan-500/50"
                  >
                    Click to attach a PDF catalog datasheet or custom form-tool drawing and view or AI-extract its dimensions.
                  </div>
                )}
              </div>
            )}

            {inspectorTab === 'edit' && (
              <div className="space-y-2.5 text-[11px]">
                <div className="grid grid-cols-3 gap-2">
                  <label className="text-slate-400">
                    Tool #
                    <input
                      value={selectedTool.toolNumber}
                      onChange={(e) =>
                        onAddOrUpdateTool({ ...selectedTool, toolNumber: e.target.value })
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                    />
                  </label>
                  <label className="col-span-2 text-slate-400">
                    Description
                    <input
                      value={selectedTool.name}
                      onChange={(e) =>
                        onAddOrUpdateTool({ ...selectedTool, name: e.target.value })
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-slate-400">
                    Category
                    <select
                      value={selectedTool.category}
                      onChange={(e) => {
                        const cat = e.target.value as ToolCategory;
                        const next = { ...selectedTool, category: cat };
                        onAddOrUpdateTool({ ...next, profile: buildToolProfile(next) });
                      }}
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-cyan-300"
                    >
                      {TOOL_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-slate-400">
                    OP Scope
                    <select
                      value={selectedTool.opSeq ?? 'ALL'}
                      onChange={(e) =>
                        onAddOrUpdateTool({
                          ...selectedTool,
                          opSeq: e.target.value as OperationSeq | 'ALL',
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-200"
                    >
                      <option value="ALL">ALL Setups</option>
                      <option value="OP10">OP10</option>
                      <option value="OP20">OP20</option>
                      <option value="OP30">OP30</option>
                      <option value="OP40">OP40</option>
                      <option value="OP50">OP50</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono">
                  <label className="text-slate-400">
                    Dia Dc (mm)
                    <input
                      type="number"
                      step={0.1}
                      min={0.2}
                      value={selectedTool.diameterMm}
                      onChange={(e) => {
                        const next = {
                          ...selectedTool,
                          diameterMm: Math.max(0.2, Number(e.target.value)),
                        };
                        onAddOrUpdateTool({ ...next, profile: buildToolProfile(next) });
                      }}
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    Corner R (mm)
                    <input
                      type="number"
                      step={0.05}
                      min={0}
                      value={selectedTool.cornerRadiusMm}
                      onChange={(e) => {
                        const next = {
                          ...selectedTool,
                          cornerRadiusMm: Math.max(0, Number(e.target.value)),
                        };
                        onAddOrUpdateTool({ ...next, profile: buildToolProfile(next) });
                      }}
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    Tip Angle (°)
                    <input
                      type="number"
                      value={selectedTool.tipAngleDeg ?? ''}
                      placeholder="e.g. 140"
                      onChange={(e) => {
                        const v = e.target.value ? Number(e.target.value) : undefined;
                        const next = { ...selectedTool, tipAngleDeg: v };
                        onAddOrUpdateTool({ ...next, profile: buildToolProfile(next) });
                      }}
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    Flute Lc (mm)
                    <input
                      type="number"
                      min={0.5}
                      value={selectedTool.fluteLengthMm}
                      onChange={(e) => {
                        const next = {
                          ...selectedTool,
                          fluteLengthMm: Math.max(0.5, Number(e.target.value)),
                        };
                        onAddOrUpdateTool({ ...next, profile: buildToolProfile(next) });
                      }}
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    Shank Ds (mm)
                    <input
                      type="number"
                      min={1}
                      value={selectedTool.shankDiameterMm}
                      onChange={(e) => {
                        const next = {
                          ...selectedTool,
                          shankDiameterMm: Math.max(1, Number(e.target.value)),
                        };
                        onAddOrUpdateTool({ ...next, profile: buildToolProfile(next) });
                      }}
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    OAL (mm)
                    <input
                      type="number"
                      min={15}
                      value={selectedTool.overallLengthMm}
                      onChange={(e) => {
                        const next = {
                          ...selectedTool,
                          overallLengthMm: Math.max(15, Number(e.target.value)),
                        };
                        onAddOrUpdateTool({ ...next, profile: buildToolProfile(next) });
                      }}
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    Flutes (z)
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={selectedTool.flutes}
                      onChange={(e) =>
                        onAddOrUpdateTool({
                          ...selectedTool,
                          flutes: Math.max(1, Number(e.target.value)),
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    Cost (₹ INR)
                    <input
                      type="number"
                      min={100}
                      step={50}
                      value={selectedTool.toolCostINR}
                      onChange={(e) =>
                        onAddOrUpdateTool({
                          ...selectedTool,
                          toolCostINR: Math.max(100, Number(e.target.value)),
                          costMode: 'manual',
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-emerald-300"
                    />
                  </label>
                  <label className="text-slate-400">
                    Usable Edges
                    <input
                      type="number"
                      min={1}
                      max={32}
                      value={selectedTool.edgesPerTool}
                      onChange={(e) =>
                        onAddOrUpdateTool({
                          ...selectedTool,
                          edgesPerTool: Math.max(1, Number(e.target.value)),
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-slate-400">
                    Holder Assembly
                    <input
                      value={selectedTool.holder}
                      onChange={(e) =>
                        onAddOrUpdateTool({ ...selectedTool, holder: e.target.value })
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    Carbide / Coating Grade
                    <input
                      value={selectedTool.grade}
                      onChange={(e) =>
                        onAddOrUpdateTool({ ...selectedTool, grade: e.target.value })
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </label>
                </div>

                <button
                  onClick={() => {
                    const est = estimateToolCostAndEdges(selectedTool);
                    onAddOrUpdateTool({
                      ...selectedTool,
                      toolCostINR: est.toolCostINR,
                      edgesPerTool: est.edgesPerTool,
                      costMode: 'assumed',
                    });
                  }}
                  className="w-full rounded-lg border border-amber-500/40 bg-amber-500/10 py-1.5 text-center text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
                >
                  Auto-Assume Tool Cost from Specs
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
