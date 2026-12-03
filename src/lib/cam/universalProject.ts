import { estimateToolCostAndEdges } from './costEstimator';
import { MACHINE_PRESETS } from './machines';
import { buildToolProfile } from './stepGenerator';
import {
  OperationSeq,
  ProjectState,
  ToolCategory,
  ToolDefinition,
} from './types';

function makeStandardTool(
  spec: Omit<
    ToolDefinition,
    | 'profile'
    | 'stepSource'
    | 'grade'
    | 'edgesPerTool'
    | 'leadAngleDeg'
    | 'flutes'
    | 'toolCostINR'
    | 'costMode'
  > & {
    flutes?: number;
    leadAngleDeg?: number;
    grade?: string;
    toolCostINR?: number;
    edgesPerTool?: number;
  }
): ToolDefinition {
  const defaultFlutes: Record<ToolCategory, number> = {
    high_feed: 4,
    endmill: 4,
    bullnose: 4,
    ballnose: 2,
    face_mill: 5,
    drill: 2,
    chamfer: 4,
    threadmill: 3,
    tap: 3,
    reamer: 6,
    boring_bar: 1,
    backchamfer: 4,
    formtool: 2,
  };
  const flutes = spec.flutes ?? defaultFlutes[spec.category];
  const grade = spec.grade ?? 'PVD AlTiN Carbide';
  const est = estimateToolCostAndEdges({
    category: spec.category,
    diameterMm: spec.diameterMm,
    overallLengthMm: spec.overallLengthMm,
    flutes,
    grade,
  });

  const base: Omit<ToolDefinition, 'profile'> = {
    ...spec,
    flutes,
    leadAngleDeg:
      spec.leadAngleDeg ??
      (spec.category === 'high_feed'
        ? 17
        : spec.category === 'drill'
          ? (spec.tipAngleDeg ?? 140) / 2
          : spec.category === 'chamfer'
            ? 45
            : 90),
    grade,
    toolCostINR: spec.toolCostINR ?? est.toolCostINR,
    costMode: spec.toolCostINR ? 'manual' : 'assumed',
    edgesPerTool: spec.edgesPerTool ?? est.edgesPerTool,
    stepSource: 'preset',
  };
  return {
    ...base,
    profile: buildToolProfile(base),
  };
}

/**
 * Clean, generic ISO/DIN Universal Carbide Starter Tool Library (zero company or part hardcoding).
 * Users can use this starter set, clear it, add tools manually, or upload .STEP/.STL 3D tools.
 */
export const STANDARD_CARBIDE_TOOLS: ToolDefinition[] = [
  makeStandardTool({
    id: 'std-t01-hfm25',
    opSeq: 'ALL',
    toolNumber: 'T01',
    name: 'Ø25 R0.8 Indexable High-Feed Cutter',
    category: 'high_feed',
    diameterMm: 25,
    cornerRadiusMm: 0.8,
    fluteLengthMm: 2.5,
    shankDiameterMm: 20,
    overallLengthMm: 70,
    holder: 'HSK-A63 Hydraulic Chuck D20',
    flutes: 4,
    edgesPerTool: 8,
  }),
  makeStandardTool({
    id: 'std-t02-bn10',
    opSeq: 'ALL',
    toolNumber: 'T02',
    name: 'Ø10 R0.5 4FL Carbide Bullnose',
    category: 'bullnose',
    diameterMm: 10,
    cornerRadiusMm: 0.5,
    fluteLengthMm: 22,
    shankDiameterMm: 10,
    overallLengthMm: 72,
    holder: 'HSK-A63 Hydraulic Chuck D10',
    flutes: 4,
  }),
  makeStandardTool({
    id: 'std-t03-em6',
    opSeq: 'ALL',
    toolNumber: 'T03',
    name: 'Ø6 4FL Finish Square Endmill',
    category: 'endmill',
    diameterMm: 6,
    cornerRadiusMm: 0,
    fluteLengthMm: 16,
    shankDiameterMm: 6,
    overallLengthMm: 57,
    holder: 'HSK-A63 Hydraulic Chuck D6',
    flutes: 4,
  }),
  makeStandardTool({
    id: 'std-t04-bn5',
    opSeq: 'ALL',
    toolNumber: 'T04',
    name: 'Ø5 R0.5 4FL Rest Bullnose',
    category: 'bullnose',
    diameterMm: 5,
    cornerRadiusMm: 0.5,
    fluteLengthMm: 13,
    shankDiameterMm: 6,
    overallLengthMm: 57,
    holder: 'HSK-A63 Hydraulic Chuck D6',
    flutes: 4,
  }),
  makeStandardTool({
    id: 'std-t05-dr65',
    opSeq: 'ALL',
    toolNumber: 'T05',
    name: 'Ø6.5 140° Solid Carbide Drill',
    category: 'drill',
    diameterMm: 6.5,
    cornerRadiusMm: 0,
    tipAngleDeg: 140,
    fluteLengthMm: 24,
    shankDiameterMm: 8,
    overallLengthMm: 64,
    holder: 'HSK-A63 Hydraulic Chuck D8',
    flutes: 2,
  }),
  makeStandardTool({
    id: 'std-t06-chf6',
    opSeq: 'ALL',
    toolNumber: 'T06',
    name: 'Ø6 90° Carbide Chamfer Mill',
    category: 'chamfer',
    diameterMm: 6,
    cornerRadiusMm: 0,
    tipAngleDeg: 90,
    fluteLengthMm: 3,
    shankDiameterMm: 6,
    overallLengthMm: 50,
    holder: 'HSK-A63 Hydraulic Chuck D6',
    flutes: 4,
  }),
  makeStandardTool({
    id: 'std-t07-tm6',
    opSeq: 'ALL',
    toolNumber: 'T07',
    name: 'M6 / 1/4" Helical Thread Mill',
    category: 'threadmill',
    diameterMm: 4.8,
    cornerRadiusMm: 0,
    fluteLengthMm: 12,
    shankDiameterMm: 6,
    overallLengthMm: 62,
    holder: 'HSK-A63 Hydraulic Chuck D6',
    flutes: 3,
  }),
  makeStandardTool({
    id: 'std-t08-rm6',
    opSeq: 'ALL',
    toolNumber: 'T08',
    name: 'Ø6.0 H7 Precision Carbide Reamer',
    category: 'reamer',
    diameterMm: 6.0,
    cornerRadiusMm: 0,
    fluteLengthMm: 18,
    shankDiameterMm: 6,
    overallLengthMm: 58,
    holder: 'HSK-A63 Hydraulic Chuck D6',
    flutes: 6,
  }),
];

/**
 * Creates a clean, universal blank workspace ready for Step 1 (Component/Blank Input),
 * Step 2 (Clamping Areas), Step 3 (Manual + 3D STEP Tool List), and Step 4 (Machining Areas).
 */
export function createUniversalBlankProject(): ProjectState {
  const defaultMachine = MACHINE_PRESETS[0];
  return {
    projectId: 'universal-cam-workspace',
    partNumber: 'PART-001',
    partName: 'New Machined Component',
    customerDrawingRef: 'Rev A',
    componentInfo: {
      fileName: 'Standard Rectangular Blank (120 × 70 × 20 mm)',
      format: 'preset',
      partBounds: { lengthX: 116, widthY: 66, heightZ: 18 },
    },
    stock: {
      form: 'rectangular_block',
      inputCondition: 'annealed_cold_drawn',
      lengthX: 120.0,
      widthY: 70.0,
      thicknessZ: 20.0,
    },
    clampingZones: [
      {
        id: 'clamp-vise-neg-y',
        name: 'Precision Vise Fixed Jaw (-Y)',
        opSeq: 'ALL',
        clampType: 'hydraulic_vise',
        x: 0,
        y: -41,
        zTop: -15,
        zBottom: -30,
        width: 112,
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
        y: 41,
        zTop: -15,
        zBottom: -30,
        width: 112,
        length: 14,
        clampingForceKn: 25,
        rigidity: 'high',
        keepOutMarginMm: 1.5,
        enabled: true,
      },
    ],
    materialId: '17-4ph-h900',
    machine: defaultMachine,
    economics: {
      currency: 'INR',
      inrPerUsd: 84.5,
      machineRateINRPerHr: defaultMachine.hourlyRateINR,
      machineRateMode: 'assumed',
      toolCostMode: 'assumed',
      controllerId: 'siemens_840d',
      electricityINRPerKwh: 9.5,
      annualVolume: 10000,
      safetyMarginPct: 82,
      minToolLifeMin: 25,
    },
    tools: STANDARD_CARBIDE_TOOLS,
    areas: [],
  };
}

export function getCycleDisplayName(cycle: string): string {
  const map: Record<string, string> = {
    high_feed: 'High-Feed Milling (HFM)',
    face_mill_zig: 'Roll-In Face Milling (Canned)',
    trochoidal_hem: 'Trochoidal HEM (New-Age)',
    adaptive_clearing: 'Adaptive Clearing (New-Age)',
    plunge_roughing: 'Z-Axis Plunge Roughing',
    circular_bore_mill: 'Circular / Helical Bore Mill',
    conventional_pocket: 'Controller Canned Pocket',
    contour_finish: 'Contour Finish',
    spiral_finish: 'Spiral High-Speed Finish',
    rest_machining: 'Corner Rest Machining',
    chipbreak_drill: 'High-Speed Chip-Break Drill (G73)',
    peck_drill: 'Deep Parabolic Peck Drill (G83)',
    rigid_tap: 'Synchronized Rigid Tapping (G84)',
    helical_threadmill: 'Helical Thread Milling',
    ream: 'Precision Reaming (G85)',
    chamfer_2d: '2D Edge Chamfering',
    back_chamfer: 'Underside Back-Chamfer',
  };
  return map[cycle] ?? cycle;
}

export const ALL_OP_SEQS: (OperationSeq | 'ALL')[] = [
  'OP10',
  'OP20',
  'OP30',
  'OP40',
  'OP50',
  'OP60',
  'ALL',
];
