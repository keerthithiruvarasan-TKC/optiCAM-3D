'use client';

import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Box,
  CheckCircle2,
  Circle,
  Cylinder,
  FileUp,
  FlaskConical,
  Layers,
  Loader2,
} from 'lucide-react';
import {
  parseObjMesh,
  ParsedPartMesh,
  parseStepPartBounds,
  parseStlMesh,
  recognizeFeaturesFromPartMesh,
} from '@/lib/cam/cadParsers';
import { MATERIALS } from '@/lib/cam/materials';
import {
  InputCondition,
  StockDimensions,
  StockForm,
  UploadedComponentInfo,
} from '@/lib/cam/types';
import { parseStepBufferWithOcct } from '@/lib/client/occtLoader';

interface Step1ComponentPanelProps {
  partNumber: string;
  partName: string;
  materialId: string;
  stock: StockDimensions;
  componentInfo?: UploadedComponentInfo;
  hasUploaded3DMesh: boolean;
  onUpdatePartMeta: (partNumber: string, partName: string) => void;
  onChangeMaterial: (materialId: string) => void;
  onUpdateStock: (stock: StockDimensions) => void;
  onLoadUploadedPart: (payload: {
    partNumber: string;
    partName: string;
    componentInfo: UploadedComponentInfo;
    partMesh: ParsedPartMesh | null;
    stock: StockDimensions;
  }) => void;
  onClearUploadedMesh: () => void;
  onNextStep: () => void;
}

const BLANK_FORMS: Array<{ id: StockForm; label: string; sub: string }> = [
  { id: 'rectangular_block', label: 'Block / Billet', sub: 'L × W × H' },
  { id: 'cylindrical_rod', label: 'Round Rod', sub: 'Ø OD × L' },
  { id: 'hollow_tube', label: 'Hollow Tube', sub: 'OD × ID × L' },
  { id: 'near_net_mim_casting', label: 'Near-Net Blank', sub: 'Cast / MIM' },
  { id: 'plate_sheet', label: 'Ground Plate', sub: 'Flat Sheet' },
];

export function Step1ComponentPanel({
  partNumber,
  partName,
  materialId,
  stock,
  componentInfo,
  hasUploaded3DMesh,
  onUpdatePartMeta,
  onChangeMaterial,
  onUpdateStock,
  onLoadUploadedPart,
  onClearUploadedMesh,
  onNextStep,
}: Step1ComponentPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parseStatus, setParseStatus] = useState<string | null>(null);

  const form = stock.form ?? 'rectangular_block';

  const processComponentBuffer = async (fileName: string, buffer: ArrayBuffer) => {
    setIsParsing(true);
    setParseStatus(null);
    try {
      const ext = fileName.split('.').pop()?.toLowerCase() || '';
      const cleanId = fileName
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .slice(0, 22)
        .toUpperCase();

      if (ext === 'stl') {
        const mesh = parseStlMesh(buffer);
        mesh.detectedFeatures = recognizeFeaturesFromPartMesh(mesh);
        const nextStock: StockDimensions = {
          form: 'rectangular_block',
          inputCondition: stock.inputCondition ?? 'annealed_cold_drawn',
          lengthX: Number((mesh.partBounds.lengthX + 4).toFixed(1)),
          widthY: Number((mesh.partBounds.widthY + 4).toFixed(1)),
          thicknessZ: Number((mesh.partBounds.heightZ + 2).toFixed(1)),
        };
        onLoadUploadedPart({
          partNumber: cleanId || 'PART-001',
          partName: fileName.replace(/\.[^.]+$/, ''),
          componentInfo: {
            fileName,
            format: 'stl',
            partBounds: mesh.partBounds,
            volumeCm3: mesh.volumeCm3,
            triangleCount: mesh.triangleCount,
          },
          partMesh: mesh,
          stock: nextStock,
        });
        setParseStatus(
          `Parsed 3D STL solid (${mesh.triangleCount} triangles · ${mesh.partBounds.lengthX}×${mesh.partBounds.widthY}×${mesh.partBounds.heightZ} mm)`
        );
      } else if (ext === 'obj') {
        const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
        const mesh = parseObjMesh(text);
        mesh.detectedFeatures = recognizeFeaturesFromPartMesh(mesh);
        const nextStock: StockDimensions = {
          form: 'rectangular_block',
          inputCondition: stock.inputCondition ?? 'annealed_cold_drawn',
          lengthX: Number((mesh.partBounds.lengthX + 4).toFixed(1)),
          widthY: Number((mesh.partBounds.widthY + 4).toFixed(1)),
          thicknessZ: Number((mesh.partBounds.heightZ + 2).toFixed(1)),
        };
        onLoadUploadedPart({
          partNumber: cleanId || 'PART-001',
          partName: fileName.replace(/\.[^.]+$/, ''),
          componentInfo: {
            fileName,
            format: 'obj',
            partBounds: mesh.partBounds,
            volumeCm3: mesh.volumeCm3,
            triangleCount: mesh.triangleCount,
          },
          partMesh: mesh,
          stock: nextStock,
        });
        setParseStatus(`Parsed 3D OBJ solid (${mesh.triangleCount} triangles)`);
      } else {
        // .STEP / .STP via OpenCASCADE WASM exact B-Rep tessellation
        const occt = await parseStepBufferWithOcct(buffer);
        if (occt && occt.positions.length > 0) {
          const sx = Math.max(2, occt.boundingBox.max[0] - occt.boundingBox.min[0]);
          const sy = Math.max(2, occt.boundingBox.max[1] - occt.boundingBox.min[1]);
          const sz = Math.max(2, occt.boundingBox.max[2] - occt.boundingBox.min[2]);
          const spans = [sx, sy, sz].sort((a, b) => b - a);
          const bounds = {
            lengthX: Number(spans[0].toFixed(2)),
            widthY: Number(spans[1].toFixed(2)),
            heightZ: Number(spans[2].toFixed(2)),
          };
          const triCount = occt.indices
            ? Math.floor(occt.indices.length / 3)
            : Math.floor(occt.positions.length / 9);
          const mesh: ParsedPartMesh = {
            positions: occt.positions,
            normals: occt.normals ?? new Float32Array(occt.positions.length),
            indices: occt.indices,
            subMeshes: occt.subMeshes,
            boundingBox: occt.boundingBox,
            partBounds: bounds,
            triangleCount: triCount,
            volumeCm3: Number(
              ((bounds.lengthX * bounds.widthY * bounds.heightZ * 0.68) / 1000).toFixed(2)
            ),
          };
          mesh.detectedFeatures = recognizeFeaturesFromPartMesh(mesh);

          const nextStock: StockDimensions = {
            form: 'rectangular_block',
            inputCondition: stock.inputCondition ?? 'annealed_cold_drawn',
            lengthX: Number((bounds.lengthX + 4).toFixed(1)),
            widthY: Number((bounds.widthY + 4).toFixed(1)),
            thicknessZ: Number((bounds.heightZ + 2).toFixed(1)),
          };

          onLoadUploadedPart({
            partNumber: cleanId || 'PART-001',
            partName: fileName.replace(/\.[^.]+$/, ''),
            componentInfo: {
              fileName,
              format: 'step',
              partBounds: bounds,
              volumeCm3: mesh.volumeCm3,
              triangleCount: triCount,
            },
            partMesh: mesh,
            stock: nextStock,
          });
          setParseStatus(
            `OpenCASCADE B-Rep parsed: ${bounds.lengthX}×${bounds.widthY}×${bounds.heightZ} mm (${occt.subMeshes?.length ?? 1} solid bodies, ${mesh.detectedFeatures.length} features detected)`
          );
        } else {
          // Pure-TS fallback for lightweight STEP exports
          const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
          const bounds = parseStepPartBounds(text);
          const nextStock: StockDimensions = {
            form: 'rectangular_block',
            inputCondition: stock.inputCondition ?? 'annealed_cold_drawn',
            lengthX: Number((bounds.lengthX + 4).toFixed(1)),
            widthY: Number((bounds.widthY + 4).toFixed(1)),
            thicknessZ: Number((bounds.heightZ + 2).toFixed(1)),
          };
          onLoadUploadedPart({
            partNumber: cleanId || 'PART-001',
            partName: bounds.productName || fileName.replace(/\.[^.]+$/, ''),
            componentInfo: {
              fileName,
              format: 'step',
              partBounds: {
                lengthX: bounds.lengthX,
                widthY: bounds.widthY,
                heightZ: bounds.heightZ,
              },
            },
            partMesh: null,
            stock: nextStock,
          });
          setParseStatus(
            `STEP bounding envelope extracted: ${bounds.lengthX}×${bounds.widthY}×${bounds.heightZ} mm`
          );
        }
      }
    } finally {
      setIsParsing(false);
    }
  };

  const handleLoadSampleStepComponent = async () => {
    setIsParsing(true);
    try {
      const res = await fetch('/api/step/sample-part');
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      await processComponentBuffer('AEROSPACE_HOUSING_120X72X20.step', buf);
    } finally {
      setIsParsing(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      {/* Step Header */}
      <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-2.5">
        <div className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider">
          Step 1 · Component Input & Raw Blank
        </div>
        <p className="text-[10px] text-slate-300 mt-0.5">
          Upload a 3D STEP/STL component model OR define a standard block, round rod, tube, or near-net blank.
        </p>
      </div>

      {/* 3D STEP / STL Component Upload Dropzone */}
      <div className="space-y-1.5">
        <div
          onClick={() => fileRef.current?.click()}
          className="cursor-pointer rounded-xl border-2 border-dashed border-cyan-500/50 bg-slate-900/70 p-3 text-center hover:border-cyan-400 hover:bg-slate-900 transition"
        >
          <input
            ref={fileRef}
            type="file"
            accept=".step,.stp,.stl,.obj,.STEP,.STP,.STL,.OBJ"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void f.arrayBuffer().then((b) => processComponentBuffer(f.name, b));
            }}
          />
          <div className="flex flex-col items-center gap-1">
            {isParsing ? (
              <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
            ) : (
              <FileUp className="h-5 w-5 text-cyan-400" />
            )}
            <span className="text-xs font-bold text-white">
              {isParsing ? 'Parsing 3D B-Rep Solid...' : 'Upload Component 3D File (.STEP / .STL / .OBJ)'}
            </span>
            <span className="text-[10px] text-slate-400">
              Exact OpenCASCADE B-Rep solid rendering + auto feature scan
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => void handleLoadSampleStepComponent()}
            disabled={isParsing}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 py-1.5 text-[10px] font-semibold text-cyan-300 hover:bg-slate-700 transition"
          >
            <FlaskConical className="h-3 w-3" /> Load Sample 3D .STEP Solid
          </button>
          {hasUploaded3DMesh && (
            <button
              onClick={onClearUploadedMesh}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[10px] text-slate-300 hover:text-white"
              title="Switch back to Standard Blank Solid"
            >
              Use Blank
            </button>
          )}
        </div>
      </div>

      {(parseStatus || (hasUploaded3DMesh && componentInfo)) && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2 text-[10px] text-emerald-200">
          <div className="flex items-center gap-1 font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">{componentInfo?.fileName}</span>
          </div>
          <div className="mt-0.5 text-emerald-300/80 font-mono">
            {parseStatus ??
              `${componentInfo?.partBounds.lengthX}×${componentInfo?.partBounds.widthY}×${componentInfo?.partBounds.heightZ} mm`}
          </div>
        </div>
      )}

      {/* Part Identity & Material */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2 text-[11px]">
        <div className="grid grid-cols-3 gap-1.5">
          <label className="text-slate-400 text-[10px]">
            Part ID
            <input
              value={partNumber}
              onChange={(e) => onUpdatePartMeta(e.target.value, partName)}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
            />
          </label>
          <label className="col-span-2 text-slate-400 text-[10px]">
            Component Name
            <input
              value={partName}
              onChange={(e) => onUpdatePartMeta(partNumber, e.target.value)}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            />
          </label>
        </div>

        <label className="block text-[10px] text-slate-400">
          Workpiece Material Alloy
          <select
            value={materialId}
            onChange={(e) => onChangeMaterial(e.target.value)}
            className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs font-semibold text-amber-300"
          >
            {MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.hardnessHRC > 0 ? `${m.hardnessHRC} HRC` : `ISO ${m.isoGroup}`})
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Standard Raw Blank / Rod / Tube Form Selector */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Input Blank Form (Blocks, Rods, Tubes, Near-Net)
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {BLANK_FORMS.map((bf) => {
            const active = form === bf.id;
            return (
              <button
                key={bf.id}
                onClick={() => {
                  const next: StockDimensions = {
                    ...stock,
                    form: bf.id,
                    outerDiameterMm:
                      bf.id === 'cylindrical_rod' || bf.id === 'hollow_tube'
                        ? stock.outerDiameterMm ?? Math.max(40, stock.widthY)
                        : stock.outerDiameterMm,
                    innerDiameterMm:
                      bf.id === 'hollow_tube'
                        ? stock.innerDiameterMm ?? Math.round((stock.widthY || 60) * 0.45)
                        : stock.innerDiameterMm,
                    skinAllowanceMm:
                      bf.id === 'near_net_mim_casting'
                        ? stock.skinAllowanceMm ?? 0.8
                        : stock.skinAllowanceMm,
                  };
                  if (bf.id === 'cylindrical_rod' || bf.id === 'hollow_tube') {
                    const od = next.outerDiameterMm ?? 70;
                    next.widthY = od;
                    next.thicknessZ = od;
                  }
                  onUpdateStock(next);
                }}
                className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition ${
                  active
                    ? 'border-cyan-400 bg-cyan-500/15 text-white'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:bg-slate-900'
                }`}
              >
                {bf.id === 'cylindrical_rod' ? (
                  <Cylinder className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                ) : bf.id === 'hollow_tube' ? (
                  <Circle className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                ) : bf.id === 'near_net_mim_casting' ? (
                  <Layers className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <Box className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-[10px] font-bold truncate">{bf.label}</div>
                  <div className="text-[9px] text-slate-400">{bf.sub}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Dimensions by Form */}
        {form === 'cylindrical_rod' || form === 'hollow_tube' ? (
          <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
            <label className="text-slate-400">
              Rod Length X
              <input
                type="number"
                min={10}
                value={stock.lengthX}
                onChange={(e) =>
                  onUpdateStock({ ...stock, lengthX: Math.max(10, Number(e.target.value)) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Outer Dia Ø
              <input
                type="number"
                min={6}
                value={stock.outerDiameterMm ?? stock.widthY}
                onChange={(e) => {
                  const v = Math.max(6, Number(e.target.value));
                  onUpdateStock({
                    ...stock,
                    outerDiameterMm: v,
                    widthY: v,
                    thicknessZ: v,
                  });
                }}
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-cyan-300"
              />
            </label>
            {form === 'hollow_tube' && (
              <label className="text-slate-400">
                Inner Bore ID
                <input
                  type="number"
                  min={2}
                  value={stock.innerDiameterMm ?? 30}
                  onChange={(e) =>
                    onUpdateStock({
                      ...stock,
                      innerDiameterMm: Math.max(2, Number(e.target.value)),
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                />
              </label>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
            <label className="text-slate-400">
              Length X (mm)
              <input
                type="number"
                min={5}
                value={stock.lengthX}
                onChange={(e) =>
                  onUpdateStock({ ...stock, lengthX: Math.max(5, Number(e.target.value)) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Width Y (mm)
              <input
                type="number"
                min={5}
                value={stock.widthY}
                onChange={(e) =>
                  onUpdateStock({ ...stock, widthY: Math.max(5, Number(e.target.value)) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              Height Z (mm)
              <input
                type="number"
                min={2}
                value={stock.thicknessZ}
                onChange={(e) =>
                  onUpdateStock({ ...stock, thicknessZ: Math.max(2, Number(e.target.value)) })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
              />
            </label>
          </div>
        )}

        {/* Input Surface Condition */}
        <label className="block text-[10px] text-slate-400">
          Raw Blank Surface / Heat-Treat Condition
          <select
            value={stock.inputCondition ?? 'annealed_cold_drawn'}
            onChange={(e) =>
              onUpdateStock({
                ...stock,
                inputCondition: e.target.value as InputCondition,
              })
            }
            className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="annealed_cold_drawn">Standard Cold-Drawn / Mill Annealed</option>
            <option value="aged_hardened">Pre-Hardened / Aged (e.g. H900 / Q&T)</option>
            <option value="mim_as_sintered">As-Sintered / Near-Net Oxide Skin</option>
            <option value="forged_cast_scale">Forged / Cast Heavy Scale (+12% Fc)</option>
          </select>
        </label>
      </div>

      {/* Next Step CTA */}
      <button
        onClick={onNextStep}
        className="mt-auto flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-500 py-2.5 text-xs font-bold text-slate-950 shadow-lg hover:brightness-110 transition"
      >
        <span>Next: ② Define Clamping Areas</span>
        <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  );
}
