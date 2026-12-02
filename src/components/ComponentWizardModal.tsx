'use client';

import React, { useRef, useState } from 'react';
import {
  Box,
  CheckCircle2,
  FileUp,
  Layers,
  Loader2,
  Lock,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import {
  parseObjMesh,
  ParsedPartMesh,
  parseStepPartBounds,
  parseStlMesh,
} from '@/lib/cam/cadParsers';
import {
  INDOMIM_TOOLS,
  UNIVERSAL_STARTER_TOOLS,
} from '@/lib/cam/indomimProject';
import { getMaterialById, MATERIALS } from '@/lib/cam/materials';
import {
  ClampingType,
  ClampingZone,
  InputCondition,
  MachiningArea,
  StockDimensions,
  StockForm,
  ToolDefinition,
  UploadedComponentInfo,
} from '@/lib/cam/types';
import { parseStepBufferWithOcct } from '@/lib/client/occtLoader';

interface ComponentWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentMaterialId: string;
  existingTools: ToolDefinition[];
  onApplyNewComponent: (payload: {
    partNumber: string;
    partName: string;
    materialId: string;
    componentInfo: UploadedComponentInfo;
    partMesh: ParsedPartMesh | null;
    stock: StockDimensions;
    clampingZones: ClampingZone[];
    tools: ToolDefinition[];
    areas: MachiningArea[];
  }) => void;
  onRestoreIndomimPreset: () => void;
}

export function ComponentWizardModal({
  isOpen,
  onClose,
  currentMaterialId,
  existingTools,
  onApplyNewComponent,
  onRestoreIndomimPreset,
}: ComponentWizardModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [isParsing, setIsParsing] = useState(false);

  const [partNumber, setPartNumber] = useState('UNIV-PART-001');
  const [partName, setPartName] = useState('Custom Uploaded Machined Component');
  const [materialId, setMaterialId] = useState(currentMaterialId || '17-4ph-h900');

  const [partLengthX, setPartLengthX] = useState(110);
  const [partWidthY, setPartWidthY] = useState(68);
  const [partHeightZ, setPartHeightZ] = useState(22);

  const [stockForm, setStockForm] = useState<StockForm>('rectangular_block');
  const [inputCondition, setInputCondition] =
    useState<InputCondition>('annealed_cold_drawn');
  const [stockAllowanceXY, setStockAllowanceXY] = useState(4);
  const [stockAllowanceZ, setStockAllowanceZ] = useState(3);
  const [rodOdMm, setRodOdMm] = useState(90);
  const [tubeIdMm, setTubeIdMm] = useState(32);
  const [mimSkinMm, setMimSkinMm] = useState(0.8);

  const [toolListChoice, setToolListChoice] = useState<
    'keep_current' | 'starter_8' | 'indomim_40' | 'manual_blank'
  >('starter_8');

  const [clampStrategy, setClampStrategy] = useState<ClampingType>('hydraulic_vise');
  const [clampForceKn, setClampForceKn] = useState(25);
  const [clampGripHeightMm, setClampGripHeightMm] = useState(4);
  const [autoSeedAreas, setAutoSeedAreas] = useState(true);
  const [includePocket, setIncludePocket] = useState(true);
  const [includeContour, setIncludeContour] = useState(true);
  const [includeHoles, setIncludeHoles] = useState(true);

  const [uploadedInfo, setUploadedInfo] = useState<UploadedComponentInfo | null>(null);
  const [parsedMesh, setParsedMesh] = useState<ParsedPartMesh | null>(null);

  if (!isOpen) return null;

  const handleUploadComponentFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setIsParsing(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const baseTitle = file.name.replace(/\.[^.]+$/, '');
      setPartNumber(baseTitle.slice(0, 20).toUpperCase());
      setPartName(`Uploaded Component (${file.name})`);

      if (ext === 'stl') {
        const buf = await file.arrayBuffer();
        const mesh = parseStlMesh(buf);
        setParsedMesh(mesh);
        setPartLengthX(mesh.partBounds.lengthX);
        setPartWidthY(mesh.partBounds.widthY);
        setPartHeightZ(mesh.partBounds.heightZ);
        setRodOdMm(Math.ceil(Math.hypot(mesh.partBounds.lengthX, mesh.partBounds.widthY) / 2) * 2);
        setUploadedInfo({
          fileName: file.name,
          format: 'stl',
          partBounds: mesh.partBounds,
          volumeCm3: mesh.volumeCm3,
          triangleCount: mesh.triangleCount,
        });
      } else if (ext === 'obj') {
        const text = await file.text();
        const mesh = parseObjMesh(text);
        setParsedMesh(mesh);
        setPartLengthX(mesh.partBounds.lengthX);
        setPartWidthY(mesh.partBounds.widthY);
        setPartHeightZ(mesh.partBounds.heightZ);
        setUploadedInfo({
          fileName: file.name,
          format: 'obj',
          partBounds: mesh.partBounds,
          volumeCm3: mesh.volumeCm3,
          triangleCount: mesh.triangleCount,
        });
      } else if (ext === 'step' || ext === 'stp') {
        const buf = await file.arrayBuffer();
        const occt = await parseStepBufferWithOcct(buf);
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
          const mesh: ParsedPartMesh = {
            positions: occt.positions,
            normals: occt.normals ?? new Float32Array(occt.positions.length),
            indices: occt.indices,
            boundingBox: occt.boundingBox,
            partBounds: bounds,
            triangleCount: Math.floor(occt.positions.length / 9),
            volumeCm3: Number(((bounds.lengthX * bounds.widthY * bounds.heightZ * 0.62) / 1000).toFixed(2)),
          };
          setParsedMesh(mesh);
          setPartLengthX(bounds.lengthX);
          setPartWidthY(bounds.widthY);
          setPartHeightZ(bounds.heightZ);
          setUploadedInfo({
            fileName: file.name,
            format: 'step',
            partBounds: bounds,
            volumeCm3: mesh.volumeCm3,
            triangleCount: mesh.triangleCount,
          });
        } else {
          const text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
          const bounds = parseStepPartBounds(text);
          if (bounds.productName) setPartName(bounds.productName);
          setParsedMesh(null);
          setPartLengthX(bounds.lengthX);
          setPartWidthY(bounds.widthY);
          setPartHeightZ(bounds.heightZ);
          setUploadedInfo({
            fileName: file.name,
            format: 'step',
            partBounds: {
              lengthX: bounds.lengthX,
              widthY: bounds.widthY,
              heightZ: bounds.heightZ,
            },
          });
        }
      } else {
        // 2D PDF / PNG / JPG Component Reference Drawing
        const reader = new FileReader();
        const dataUrl = await new Promise<string>((resolve) => {
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
        setParsedMesh(null);
        setUploadedInfo({
          fileName: file.name,
          format: 'drawing',
          partBounds: {
            lengthX: partLengthX,
            widthY: partWidthY,
            heightZ: partHeightZ,
          },
          referenceDataUrl: dataUrl,
          referenceMimeType: file.type || 'application/pdf',
        });
      }
    } finally {
      setIsParsing(false);
    }
  };

  const handleFinishWizard = () => {
    const stockLengthX =
      stockForm === 'cylindrical_rod' || stockForm === 'hollow_tube'
        ? Number((partLengthX + stockAllowanceZ).toFixed(2))
        : Number((partLengthX + stockAllowanceXY).toFixed(2));
    const stockWidthY =
      stockForm === 'cylindrical_rod' || stockForm === 'hollow_tube'
        ? rodOdMm
        : Number((partWidthY + stockAllowanceXY).toFixed(2));
    const stockThicknessZ =
      stockForm === 'cylindrical_rod' || stockForm === 'hollow_tube'
        ? rodOdMm
        : Number((partHeightZ + stockAllowanceZ).toFixed(2));

    const stock: StockDimensions = {
      form: stockForm,
      inputCondition,
      lengthX: stockLengthX,
      widthY: stockWidthY,
      thicknessZ: stockThicknessZ,
      outerDiameterMm:
        stockForm === 'cylindrical_rod' || stockForm === 'hollow_tube'
          ? rodOdMm
          : undefined,
      innerDiameterMm: stockForm === 'hollow_tube' ? tubeIdMm : undefined,
      skinAllowanceMm: stockForm === 'near_net_mim_casting' ? mimSkinMm : undefined,
    };

    // Build Clamping Zones from Step 2
    const clampingZones: ClampingZone[] = [];
    if (clampStrategy === 'hydraulic_vise') {
      clampingZones.push(
        {
          id: 'wiz-clamp-1',
          name: 'Vise Fixed Jaw (-Y)',
          opSeq: 'ALL',
          clampType: 'hydraulic_vise',
          x: 0,
          y: -(stockWidthY / 2 + 6),
          zTop: -(stockThicknessZ - clampGripHeightMm),
          zBottom: -(stockThicknessZ + 12),
          width: stockLengthX * 0.9,
          length: 12,
          clampingForceKn: clampForceKn,
          rigidity: clampGripHeightMm >= 4 ? 'high' : 'medium',
          keepOutMarginMm: 1.5,
          enabled: true,
        },
        {
          id: 'wiz-clamp-2',
          name: 'Vise Movable Jaw (+Y)',
          opSeq: 'ALL',
          clampType: 'hydraulic_vise',
          x: 0,
          y: stockWidthY / 2 + 6,
          zTop: -(stockThicknessZ - clampGripHeightMm),
          zBottom: -(stockThicknessZ + 12),
          width: stockLengthX * 0.9,
          length: 12,
          clampingForceKn: clampForceKn,
          rigidity: clampGripHeightMm >= 4 ? 'high' : 'medium',
          keepOutMarginMm: 1.5,
          enabled: true,
        }
      );
    } else if (clampStrategy === 'toe_clamp') {
      clampingZones.push(
        {
          id: 'wiz-toe-left',
          name: 'Left Top Toe Clamp (-X Keep-Out)',
          opSeq: 'OP10',
          clampType: 'toe_clamp',
          x: -stockLengthX / 2 + 6,
          y: 0,
          zTop: 8,
          zBottom: -4,
          width: 14,
          length: Math.min(28, stockWidthY * 0.4),
          clampingForceKn: clampForceKn,
          rigidity: 'medium',
          keepOutMarginMm: 2.5,
          enabled: true,
        },
        {
          id: 'wiz-toe-right',
          name: 'Right Top Toe Clamp (+X Keep-Out)',
          opSeq: 'OP10',
          clampType: 'toe_clamp',
          x: stockLengthX / 2 - 6,
          y: 0,
          zTop: 8,
          zBottom: -4,
          width: 14,
          length: Math.min(28, stockWidthY * 0.4),
          clampingForceKn: clampForceKn,
          rigidity: 'medium',
          keepOutMarginMm: 2.5,
          enabled: true,
        }
      );
    } else if (clampStrategy === 'three_jaw_chuck') {
      clampingZones.push({
        id: 'wiz-chuck',
        name: '3-Jaw Chuck / Collet Grip (-X End)',
        opSeq: 'ALL',
        clampType: 'three_jaw_chuck',
        x: -stockLengthX / 2 - 8,
        y: 0,
        zTop: 2,
        zBottom: -stockThicknessZ - 2,
        width: 22,
        length: stockWidthY + 10,
        clampingForceKn: clampForceKn,
        rigidity: 'high',
        keepOutMarginMm: 3.0,
        enabled: true,
      });
    } else {
      clampingZones.push({
        id: 'wiz-zeropoint',
        name: 'Under-Body Zero-Point / Fixture Pins',
        opSeq: 'ALL',
        clampType: clampStrategy,
        x: 0,
        y: 0,
        zTop: -stockThicknessZ - 0.5,
        zBottom: -stockThicknessZ - 16,
        width: stockLengthX * 0.75,
        length: stockWidthY * 0.75,
        clampingForceKn: clampForceKn,
        rigidity: 'high',
        keepOutMarginMm: 1.0,
        enabled: true,
      });
    }

    // Choose Tool Magazine
    let selectedTools: ToolDefinition[] = existingTools;
    if (toolListChoice === 'starter_8') {
      selectedTools = UNIVERSAL_STARTER_TOOLS.map((t) => ({ ...t, opSeq: 'ALL' }));
    } else if (toolListChoice === 'indomim_40') {
      selectedTools = INDOMIM_TOOLS.map((t) => ({ ...t, overrideRpm: undefined, overrideFeed: undefined }));
    } else if (toolListChoice === 'manual_blank') {
      selectedTools = [
        {
          ...UNIVERSAL_STARTER_TOOLS[1],
          id: 'custom-t1',
          opSeq: 'ALL',
          toolNumber: 'T01',
          name: 'Ø10R0.5 Universal Carbide Bullnose',
          stepSource: 'manual_entry',
        },
      ];
    }

    const mat = getMaterialById(materialId);
    const faceTool =
      selectedTools.find((t) => t.category === 'high_feed' || t.category === 'face_mill') ??
      selectedTools[0];
    const roughTool =
      selectedTools.find((t) => t.category === 'bullnose' || t.category === 'endmill') ??
      selectedTools[0];
    const finishTool =
      selectedTools.find((t) => t.category === 'endmill' && t.diameterMm <= 8) ??
      roughTool;
    const drillTool =
      selectedTools.find((t) => t.category === 'drill') ?? selectedTools[0];

    const seededAreas: MachiningArea[] = [];
    if (autoSeedAreas) {
      const faceDepth =
        stockForm === 'near_net_mim_casting'
          ? mimSkinMm
          : Math.max(0.8, stockAllowanceZ * 0.5);

      // Avoid top toe-clamps on X ends if toe_clamp selected
      const safeFaceW =
        clampStrategy === 'toe_clamp'
          ? Math.max(20, partLengthX - 36)
          : stockLengthX;

      seededAreas.push({
        id: 'univ-op10-face',
        opSeq: 'OP10',
        name: 'OP10-01 Datum Top Face Milling',
        featureType: 'face',
        shape: 'rectangle',
        x: 0,
        y: 0,
        width: Number(safeFaceW.toFixed(1)),
        length: Number(stockWidthY.toFixed(1)),
        zTop: 0,
        zBottom: Number((-faceDepth).toFixed(2)),
        cornerRadiusMm: 0,
        targetRaUm: 1.2,
        toleranceMm: 0.04,
        assignedToolId: faceTool.id,
        cycle: faceTool.category === 'high_feed' ? 'high_feed' : 'face_mill_zig',
        params: {
          vc: mat.recommendedVc.high_feed,
          fz: mat.defaultHm.high_feed * 1.4,
          ae: Number((faceTool.diameterMm * 0.65).toFixed(2)),
          ap: Number(Math.min(faceDepth, 0.6).toFixed(2)),
          coolantPressureBar: 35,
        },
        enabled: true,
      });

      if (includePocket) {
        const pDepth = Number((faceDepth + Math.min(12, partHeightZ * 0.45)).toFixed(2));
        seededAreas.push({
          id: 'univ-op10-pocket',
          opSeq: 'OP10',
          name: 'OP10-02 Primary Cavity Dynamic Clearing',
          featureType: 'pocket',
          shape: stockForm === 'cylindrical_rod' || stockForm === 'hollow_tube' ? 'circle' : 'stadium',
          x: 0,
          y: 0,
          width: Number((partLengthX * 0.58).toFixed(1)),
          length: Number((partWidthY * 0.58).toFixed(1)),
          zTop: Number((-faceDepth).toFixed(2)),
          zBottom: -pDepth,
          cornerRadiusMm: 6,
          islandAreaRatio: 0.15,
          targetRaUm: 1.2,
          toleranceMm: 0.03,
          assignedToolId: roughTool.id,
          cycle: 'trochoidal_hem',
          params: {
            vc: mat.recommendedVc.trochoidal_hem,
            fz: Number((mat.defaultHm.trochoidal_hem * 1.6).toFixed(4)),
            ae: Number((roughTool.diameterMm * 0.1).toFixed(2)),
            ap: Number(Math.min(pDepth - faceDepth, roughTool.diameterMm * 1.3).toFixed(2)),
            coolantPressureBar: 40,
          },
          enabled: true,
        });
      }

      if (includeContour && clampStrategy !== 'toe_clamp') {
        seededAreas.push({
          id: 'univ-op10-contour',
          opSeq: 'OP10',
          name: 'OP10-03 Outer Part Profile Finish',
          featureType: 'contour',
          shape:
            stockForm === 'cylindrical_rod' || stockForm === 'hollow_tube'
              ? 'circle'
              : 'rectangle',
          x: 0,
          y: 0,
          width: partLengthX,
          length: partWidthY,
          zTop: Number((-faceDepth).toFixed(2)),
          zBottom: Number((-Math.min(stockThicknessZ - clampGripHeightMm - 0.5, partHeightZ)).toFixed(2)),
          cornerRadiusMm: 4,
          targetRaUm: 1.2,
          toleranceMm: 0.02,
          assignedToolId: finishTool.id,
          cycle: 'contour_finish',
          params: {
            vc: mat.recommendedVc.contour_finish,
            fz: mat.defaultHm.contour_finish,
            ae: 0.25,
            ap: Number(Math.min(8, finishTool.diameterMm).toFixed(2)),
            coolantPressureBar: 35,
          },
          enabled: true,
        });
      }

      if (includeHoles) {
        seededAreas.push({
          id: 'univ-op10-holes',
          opSeq: 'OP10',
          name: 'OP10-04 (4x) Mounting / Feature Holes',
          featureType: 'hole',
          shape: 'hole_pattern',
          x: 0,
          y: 0,
          width: Number((partLengthX * 0.75).toFixed(1)),
          length: Number((partWidthY * 0.72).toFixed(1)),
          zTop: Number((-faceDepth).toFixed(2)),
          zBottom: Number((-Math.min(stockThicknessZ, faceDepth + 12)).toFixed(2)),
          cornerRadiusMm: 3,
          holeCount: 4,
          holeDiameterMm: drillTool.diameterMm,
          targetRaUm: 1.6,
          toleranceMm: 0.04,
          assignedToolId: drillTool.id,
          cycle: 'chipbreak_drill',
          params: {
            vc: mat.recommendedVc.chipbreak_drill,
            fz: mat.defaultHm.chipbreak_drill,
            ae: drillTool.diameterMm,
            ap: 12,
            coolantPressureBar: 45,
          },
          enabled: true,
        });
      }
    }

    onApplyNewComponent({
      partNumber,
      partName,
      materialId,
      componentInfo: uploadedInfo ?? {
        fileName: `${partNumber}.step`,
        format: 'preset',
        partBounds: {
          lengthX: partLengthX,
          widthY: partWidthY,
          heightZ: partHeightZ,
        },
      },
      partMesh: parsedMesh,
      stock,
      clampingZones,
      tools: selectedTools,
      areas: seededAreas,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Upload className="h-4 w-4 text-cyan-400" />
              Universal Component Upload & Workholding Setup Wizard
            </h2>
            <p className="text-[11px] text-slate-400">
              Upload any 3D part (.STEP, .STL, .OBJ) or 2D drawing (.PDF, .PNG) → Configure Blank Form, Clamping Zones & Machining Areas
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                onRestoreIndomimPreset();
                onClose();
              }}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700 transition"
              title="Restore pre-engineered IndoMIM INTMZZ0184 project"
            >
              <RotateCcw className="h-3 w-3 text-amber-400" /> Load INTMZZ0184 Preset
            </button>
            <button
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-900/80 px-5 py-2 text-xs font-semibold">
          <button
            onClick={() => setStep(1)}
            className={`flex items-center gap-2 py-1 text-left ${
              step === 1 ? 'text-cyan-300' : 'text-slate-400'
            }`}
          >
            <Box className="h-4 w-4" /> 1. Component & Stock Form
          </button>
          <button
            onClick={() => setStep(2)}
            className={`flex items-center gap-2 py-1 text-left ${
              step === 2 ? 'text-cyan-300' : 'text-slate-400'
            }`}
          >
            <Lock className="h-4 w-4" /> 2. Clamping / Workholding
          </button>
          <button
            onClick={() => setStep(3)}
            className={`flex items-center gap-2 py-1 text-left ${
              step === 3 ? 'text-cyan-300' : 'text-slate-400'
            }`}
          >
            <Layers className="h-4 w-4" /> 3. Machining Areas & Tools
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {step === 1 && (
            <div className="space-y-4">
              {/* File Dropzone */}
              <div
                onClick={() => fileRef.current?.click()}
                className="cursor-pointer rounded-xl border-2 border-dashed border-cyan-500/40 bg-slate-950/70 p-4 text-center hover:border-cyan-400 transition"
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".step,.stp,.stl,.obj,.pdf,.png,.jpg,.jpeg"
                  className="hidden"
                  onChange={(e) => void handleUploadComponentFile(e.target.files)}
                />
                <div className="flex flex-col items-center gap-1">
                  {isParsing ? (
                    <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
                  ) : (
                    <FileUp className="h-6 w-6 text-cyan-400" />
                  )}
                  <span className="text-xs font-bold text-slate-100">
                    {isParsing
                      ? 'Analyzing Component Geometry...'
                      : 'Upload 3D Component (.STEP, .STP, .STL, .OBJ) or Drawing (.PDF, .PNG)'}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Automatically measures finished envelope & renders 3D part inside raw stock
                  </span>
                </div>
              </div>

              {uploadedInfo && (
                <div className="flex items-center justify-between rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    Loaded: {uploadedInfo.fileName} ({uploadedInfo.format.toUpperCase()})
                  </span>
                  <span className="font-mono text-[11px]">
                    Envelope: {partLengthX} × {partWidthY} × {partHeightZ} mm
                    {uploadedInfo.triangleCount ? ` · ${uploadedInfo.triangleCount} tris` : ''}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3 text-xs">
                <label className="text-slate-400">
                  Part Number
                  <input
                    value={partNumber}
                    onChange={(e) => setPartNumber(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="text-slate-400">
                  Component Description
                  <input
                    value={partName}
                    onChange={(e) => setPartName(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </label>
                <label className="text-slate-400">
                  Component Material
                  <select
                    value={materialId}
                    onChange={(e) => setMaterialId(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-amber-300"
                  >
                    {MATERIALS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Finished Part Envelope */}
              <div className="grid grid-cols-3 gap-3 font-mono text-xs">
                <label className="text-slate-400">
                  Finished Length X (mm)
                  <input
                    type="number"
                    min={2}
                    value={partLengthX}
                    onChange={(e) => setPartLengthX(Math.max(2, Number(e.target.value)))}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </label>
                <label className="text-slate-400">
                  Finished Width Y (mm)
                  <input
                    type="number"
                    min={2}
                    value={partWidthY}
                    onChange={(e) => setPartWidthY(Math.max(2, Number(e.target.value)))}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </label>
                <label className="text-slate-400">
                  Finished Height Z (mm)
                  <input
                    type="number"
                    min={1}
                    value={partHeightZ}
                    onChange={(e) => setPartHeightZ(Math.max(1, Number(e.target.value)))}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </label>
              </div>

              {/* Raw Blank Form & Input Condition */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="text-slate-400">
                  Input Raw Material Form
                  <select
                    value={stockForm}
                    onChange={(e) => {
                      const f = e.target.value as StockForm;
                      setStockForm(f);
                      if (f === 'cylindrical_rod' || f === 'hollow_tube') {
                        setClampStrategy('three_jaw_chuck');
                      }
                      if (f === 'near_net_mim_casting') {
                        setInputCondition('mim_as_sintered');
                      }
                    }}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-semibold text-cyan-300"
                  >
                    <option value="rectangular_block">Standard Saw-Cut Block / Billet</option>
                    <option value="cylindrical_rod">Cylindrical Round Rod / Bar (Ø × L)</option>
                    <option value="hollow_tube">Hollow Tube / Pipe (OD × ID × L)</option>
                    <option value="near_net_mim_casting">
                      MIM Sintered / Investment Cast / Forged Near-Net
                    </option>
                    <option value="plate_sheet">Precision Ground Plate / Sheet</option>
                  </select>
                </label>

                <label className="text-slate-400">
                  Surface / Heat-Treat Input Condition
                  <select
                    value={inputCondition}
                    onChange={(e) => setInputCondition(e.target.value as InputCondition)}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  >
                    <option value="annealed_cold_drawn">Standard Cold-Drawn / Mill Annealed</option>
                    <option value="aged_hardened">Pre-Hardened / Aged (e.g. H900 / Q&T)</option>
                    <option value="mim_as_sintered">MIM As-Sintered Surface Skin</option>
                    <option value="forged_cast_scale">Forged / Sand-Cast Abrasive Scale (+12% Fc)</option>
                  </select>
                </label>
              </div>

              {/* Form-specific stock parameters */}
              {stockForm === 'cylindrical_rod' || stockForm === 'hollow_tube' ? (
                <div className="grid grid-cols-3 gap-3 font-mono text-xs">
                  <label className="text-slate-400">
                    Bar Outer Dia Ø (mm)
                    <input
                      type="number"
                      min={5}
                      value={rodOdMm}
                      onChange={(e) => setRodOdMm(Math.max(5, Number(e.target.value)))}
                      className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                    />
                  </label>
                  {stockForm === 'hollow_tube' && (
                    <label className="text-slate-400">
                      Tube Inner Bore ID Ø (mm)
                      <input
                        type="number"
                        min={1}
                        value={tubeIdMm}
                        onChange={(e) => setTubeIdMm(Math.max(1, Number(e.target.value)))}
                        className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                      />
                    </label>
                  )}
                  <label className="text-slate-400">
                    Axial Length Allowance (mm)
                    <input
                      type="number"
                      min={0}
                      value={stockAllowanceZ}
                      onChange={(e) => setStockAllowanceZ(Math.max(0, Number(e.target.value)))}
                      className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                    />
                  </label>
                </div>
              ) : stockForm === 'near_net_mim_casting' ? (
                <div className="grid grid-cols-2 gap-3 font-mono text-xs">
                  <label className="text-slate-400">
                    Near-Net Functional Skin Stock (mm)
                    <input
                      type="number"
                      step={0.1}
                      min={0.2}
                      value={mimSkinMm}
                      onChange={(e) => setMimSkinMm(Math.max(0.2, Number(e.target.value)))}
                      className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-emerald-300"
                    />
                  </label>
                  <div className="flex items-end text-[11px] font-sans text-slate-400 pb-1">
                    Only machines {mimSkinMm} mm functional allowance instead of full solid block volume!
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 font-mono text-xs">
                  <label className="text-slate-400">
                    XY Side Stock Allowance Total (mm)
                    <input
                      type="number"
                      min={0}
                      value={stockAllowanceXY}
                      onChange={(e) => setStockAllowanceXY(Math.max(0, Number(e.target.value)))}
                      className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    Z Top/Bottom Stock Allowance Total (mm)
                    <input
                      type="number"
                      min={0}
                      value={stockAllowanceZ}
                      onChange={(e) => setStockAllowanceZ(Math.max(0, Number(e.target.value)))}
                      className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
                <strong>Mandatory Workholding Step:</strong> Define where clamps/jaws hold the
                component. OptiCAM 3D renders clamps in 3D, checks clamping rigidity against
                cutting forces, and flags any toolpath-clamp collision! You can also drag custom
                clamps directly onto the 3D stock afterwards.
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="text-slate-400">
                  Primary Workholding / Fixture Type
                  <select
                    value={clampStrategy}
                    onChange={(e) => setClampStrategy(e.target.value as ClampingType)}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-semibold text-amber-300"
                  >
                    <option value="hydraulic_vise">Hydraulic Self-Centering Vise (±Y Jaws)</option>
                    <option value="toe_clamp">Top Strap / Toe Clamps (±X Keep-Out Zones)</option>
                    <option value="zero_point_pallet">Under-Face Zero-Point Pull Studs</option>
                    <option value="three_jaw_chuck">3-Jaw Chuck / Collet (Rods & Tubes)</option>
                    <option value="custom_fixture_pin">Dedicated Tombstone Dowel + Swing Clamp</option>
                  </select>
                </label>

                <label className="text-slate-400 font-mono">
                  Clamping Force (kN)
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={clampForceKn}
                    onChange={(e) => setClampForceKn(Math.max(2, Number(e.target.value)))}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </label>

                <label className="text-slate-400 font-mono">
                  Jaw Grip Height Z (mm)
                  <input
                    type="number"
                    min={1.5}
                    max={30}
                    step={0.5}
                    value={clampGripHeightMm}
                    onChange={(e) => setClampGripHeightMm(Math.max(1.5, Number(e.target.value)))}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </label>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Tool Magazine Selection
                </label>
                <select
                  value={toolListChoice}
                  onChange={(e) =>
                    setToolListChoice(
                      e.target.value as
                        | 'keep_current'
                        | 'starter_8'
                        | 'indomim_40'
                        | 'manual_blank'
                    )
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-cyan-300 font-semibold"
                >
                  <option value="starter_8">
                    Universal 8-Tool Carbide Starter Kit (HFM, Bullnose, Endmill, Drill, Threadmill, Chamfer)
                  </option>
                  <option value="keep_current">
                    Keep Current Tool List ({existingTools.length} tools)
                  </option>
                  <option value="indomim_40">
                    IndoMIM Full 40-Tool Production Magazine
                  </option>
                  <option value="manual_blank">
                    Start Fresh Manual Tool List (Add Manual / 3D STEP / 2D DXF / PDF Tools)
                  </option>
                </select>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                <label className="flex items-center gap-2 font-semibold text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSeedAreas}
                    onChange={(e) => setAutoSeedAreas(e.target.checked)}
                    className="h-4 w-4 accent-cyan-500"
                  />
                  Auto-Generate Initial Machining Areas Scaled to Component Envelope
                </label>

                {autoSeedAreas && (
                  <div className="grid grid-cols-3 gap-2 pl-6 pt-1 text-slate-300">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={includePocket}
                        onChange={(e) => setIncludePocket(e.target.checked)}
                        className="accent-cyan-500"
                      />
                      Primary Cavity (HEM)
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={includeContour}
                        onChange={(e) => setIncludeContour(e.target.checked)}
                        className="accent-cyan-500"
                      />
                      Outer Contour Finish
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={includeHoles}
                        onChange={(e) => setIncludeHoles(e.target.checked)}
                        className="accent-cyan-500"
                      />
                      Hole Pattern (G73)
                    </label>
                  </div>
                )}
                <p className="text-[11px] text-slate-400 pl-6">
                  After creation, you can draw additional Machining Areas & Clamping Zones directly on the 3D model or ask Gemini AI Strategist to synthesize operations!
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950 px-5 py-3">
          <div className="text-[11px] text-slate-400">
            Step {step} of 3
          </div>
          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Back
              </button>
            )}
            {step < 3 ? (
              <button
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
              >
                Next Step →
              </button>
            ) : (
              <button
                onClick={handleFinishWizard}
                className="rounded-lg bg-gradient-to-r from-emerald-500 to-cyan-500 px-5 py-1.5 text-xs font-bold text-slate-950 shadow-lg hover:brightness-110"
              >
                Initialize Component & Generate 3D CAM
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
