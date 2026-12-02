export type IsoGroup = 'P' | 'M' | 'K' | 'N' | 'S' | 'H';

export type OperationSeq = 'OP10' | 'OP20' | 'OP30' | 'OP40' | 'OP50' | 'OP60';

export type MachiningCycle =
  | 'high_feed'
  | 'trochoidal_hem'
  | 'adaptive_clearing'
  | 'conventional_pocket'
  | 'contour_finish'
  | 'spiral_finish'
  | 'rest_machining'
  | 'peck_drill'
  | 'helical_threadmill'
  | 'ream'
  | 'chamfer_2d'
  | 'back_chamfer'
  | 'face_mill_zig'
  | 'plunge_roughing'
  | 'circular_bore_mill'
  | 'chipbreak_drill'
  | 'rigid_tap';

export type ControllerFamily =
  | 'siemens_840d'
  | 'fanuc_31i'
  | 'heidenhain_tnc640'
  | 'haas_ngc'
  | 'mazak_smooth'
  | 'mitsubishi_m80';

export interface ControllerSpec {
  id: ControllerFamily;
  name: string;
  vendor: string;
  fileExtension: string;
  lookAheadCorneringFactor: number; // < 1.0 means faster high-speed look-ahead smoothing
  hsmSmoothingCode: string;
  cannedCyclesSummary: string[];
  description: string;
}

export type StockForm =
  | 'rectangular_block'
  | 'cylindrical_rod'
  | 'hollow_tube'
  | 'near_net_mim_casting'
  | 'plate_sheet';

export type InputCondition =
  | 'annealed_cold_drawn'
  | 'aged_hardened'
  | 'mim_as_sintered'
  | 'forged_cast_scale';

export type ClampingType =
  | 'hydraulic_vise'
  | 'toe_clamp'
  | 'zero_point_pallet'
  | 'three_jaw_chuck'
  | 'custom_fixture_pin';

export type ClampingRigidity = 'high' | 'medium' | 'light_thinwall';

export interface ClampingZone {
  id: string;
  name: string;
  opSeq: OperationSeq | 'ALL';
  clampType: ClampingType;
  x: number;
  y: number;
  zTop: number;
  zBottom: number;
  width: number;
  length: number;
  clampingForceKn: number;
  rigidity: ClampingRigidity;
  keepOutMarginMm: number;
  enabled: boolean;
}

export interface UploadedComponentInfo {
  fileName: string;
  format: 'step' | 'stl' | 'obj' | 'drawing' | 'preset';
  partBounds: {
    lengthX: number;
    widthY: number;
    heightZ: number;
  };
  volumeCm3?: number;
  triangleCount?: number;
  referenceDataUrl?: string;
  referenceMimeType?: string;
}

export interface MaterialSpec {
  id: string;
  name: string;
  isoGroup: IsoGroup;
  hardnessHRC: number;
  tensileMPa: number;
  kc1_1: number; // N/mm^2 specific cutting force at h=1mm
  mc: number; // Kienzle exponent
  thermalConductivity: number; // W/(m*K)
  workHardeningFactor: number; // >= 1.0
  taylorC: number; // reference Vc (m/min) for 1 min tool life at ref feed/depth
  taylorN: number; // speed exponent (typically 0.20 - 0.30 for carbide in PH SS)
  taylorAlpha: number; // feed exponent
  taylorBeta: number; // depth exponent
  recommendedVc: Record<MachiningCycle, number>;
  defaultHm: Record<MachiningCycle, number>;
  notes: string;
}

export interface PowerCurvePoint {
  rpm: number;
  powerS1Kw: number;
  powerS6Kw: number;
  torqueS1Nm: number;
  torqueS6Nm: number;
}

export interface MachineSpec {
  id: string;
  name: string;
  spindleCount: number;
  taper: string;
  maxRPM: number;
  ratedPowerKwS1: number;
  peakPowerKwS6: number;
  maxTorqueNmS1: number;
  maxTorqueNmS6: number;
  cornerRPM: number;
  efficiency: number;
  rapidFeedMmMin: number;
  atcTimeSec: number;
  indexTimeSec: number;
  loadUnloadTimeSec: number;
  hourlyRateINR: number;
  hourlyRateUSD: number;
  powerCurvePoints: PowerCurvePoint[];
}

export type ToolCategory =
  | 'high_feed'
  | 'endmill'
  | 'bullnose'
  | 'ballnose'
  | 'face_mill'
  | 'drill'
  | 'chamfer'
  | 'threadmill'
  | 'tap'
  | 'reamer'
  | 'boring_bar'
  | 'backchamfer'
  | 'formtool';

export interface ToolProfilePoint {
  z: number; // axial distance from tip (mm), 0 = tip
  r: number; // radius at axial height z (mm)
}

export interface ToolAttachment2D {
  fileName: string;
  format: 'dxf' | 'svg' | 'image';
  dataUrl?: string;
  dxfPolylines?: [number, number][][];
  estimatedWidthMm?: number;
  estimatedHeightMm?: number;
}

export interface ToolAttachmentPdf {
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

export interface ToolDefinition {
  id: string;
  opSeq?: OperationSeq | 'ALL';
  toolNumber: string;
  name: string;
  category: ToolCategory;
  diameterMm: number;
  cornerRadiusMm: number;
  tipAngleDeg?: number;
  fluteLengthMm: number;
  neckDiameterMm?: number;
  workingLengthMm?: number;
  shankDiameterMm: number;
  overallLengthMm: number;
  stickoutMm?: number;
  helixAngleDeg?: number;
  flutes: number;
  leadAngleDeg: number; // 90 deg for square endmill, ~15-20 deg for high-feed
  holder: string;
  grade: string;
  toolCostINR: number;
  costMode?: 'manual' | 'assumed';
  edgesPerTool: number;
  stepSource: 'imported_step' | 'generated_step' | 'manual_entry' | 'preset';
  profile: ToolProfilePoint[];
  drawing2D?: ToolAttachment2D;
  drawingPdf?: ToolAttachmentPdf;
  stepWarnings?: string[];
  originalRemarks?: string;
  overrideRpm?: number;
  overrideFeed?: number;
}

export type FeatureType =
  | 'face'
  | 'pocket'
  | 'contour'
  | 'slot'
  | 'hole'
  | 'thread'
  | 'chamfer';

export type AreaShape =
  | 'rectangle'
  | 'stadium'
  | 'circle'
  | 'contour_oval'
  | 'slot'
  | 'hole_pattern';

export interface CuttingParams {
  vc: number; // m/min
  fz: number; // mm/tooth (or mm/rev for drill/ream/tap)
  ae: number; // radial stepover mm
  ap: number; // axial depth per pass mm
  coolantPressureBar: number;
  previousToolDiaMm?: number;
}

export interface MachiningArea {
  id: string;
  opSeq: OperationSeq;
  name: string;
  featureType: FeatureType;
  shape: AreaShape;
  x: number; // center X relative to stock center (mm)
  y: number; // center Y relative to stock center (mm)
  width: number; // X span or diameter (mm)
  length: number; // Y span (mm)
  zTop: number; // Z=0 at top of stock, negative downward
  zBottom: number; // negative mm
  cornerRadiusMm: number;
  holeCount?: number;
  holeDiameterMm?: number;
  threadPitchMm?: number;
  islandAreaRatio?: number; // 0..0.85 fraction of area occupied by islands
  perimeterMm?: number;
  targetRaUm: number;
  toleranceMm: number;
  assignedToolId: string;
  cycle: MachiningCycle;
  params: CuttingParams;
  enabled: boolean;
  notes?: string;
}

export interface ToolpathSegment {
  type: 'rapid' | 'ramp' | 'cut' | 'link';
  points: [number, number, number][]; // [x, y, z] in mm, z=0 top of stock
  feedMmMin: number;
  engagementAngleDeg?: number;
}

export interface OperationResult {
  areaId: string;
  areaName: string;
  opSeq: OperationSeq;
  toolId: string;
  toolName: string;
  cycle: MachiningCycle;
  controllerCycleCode?: string;
  rpm: number;
  effectiveVc: number;
  fzCommand: number;
  fzEffective: number;
  hmMm: number;
  rctf: number;
  feedMmMin: number;
  mrrCm3Min: number;
  kcNmm2: number;
  fcNewton: number;
  ffNewton: number;
  cuttingPowerKw: number;
  motorPowerKw: number;
  torqueNm: number;
  spindlePowerPct: number;
  spindleTorquePct: number;
  deflectionUm: number;
  predictedRaUm: number;
  taylorToolLifeMin: number;
  cuttingTimeSec: number;
  rampTimeSec: number;
  linkTimeSec: number;
  rapidTimeSec: number;
  totalOpTimeSec: number;
  removedVolumeCm3: number;
  pathLengthMm: number;
  costMachineINR: number;
  costToolingINR: number;
  costEnergyINR: number;
  costTotalINR: number;
  clampCollision?: boolean;
  warnings: string[];
  status: 'ok' | 'warning' | 'overload';
  segments: ToolpathSegment[];
}

export interface EconomicsConfig {
  currency: 'INR' | 'USD';
  inrPerUsd: number;
  machineRateINRPerHr: number;
  machineRateMode?: 'manual' | 'assumed';
  toolCostMode?: 'manual' | 'assumed';
  controllerId?: ControllerFamily;
  electricityINRPerKwh: number;
  annualVolume: number;
  safetyMarginPct: number; // max allowed spindle load %
  minToolLifeMin: number;
}

export interface StockDimensions {
  form?: StockForm;
  inputCondition?: InputCondition;
  lengthX: number; // 157 mm (or rod length)
  widthY: number; // 80 mm (or rod OD)
  thicknessZ: number; // 15 mm (or rod OD)
  outerDiameterMm?: number; // for cylindrical_rod / hollow_tube
  innerDiameterMm?: number; // for hollow_tube
  skinAllowanceMm?: number; // for near_net_mim_casting
}

export interface SetupSummary {
  opSeq: OperationSeq | 'ALL';
  materialId: string;
  machineId: string;
  controllerId?: ControllerFamily;
  operations: OperationResult[];
  cuttingTimeSec: number;
  rampTimeSec: number;
  linkTimeSec: number;
  rapidTimeSec: number;
  atcCount: number;
  atcTimeSec: number;
  indexTimeSec: number;
  loadUnloadTimeSec: number;
  totalMachineCycleTimeSec: number;
  effectivePartCycleTimeSec: number; // divided by spindleCount
  partsPerHour: number;
  partsPer8HrShift: number;
  peakPowerKw: number;
  peakPowerPct: number;
  peakTorqueNm: number;
  peakTorquePct: number;
  avgMrrCm3Min: number;
  totalRemovedVolumeCm3: number;
  costMachinePerPartINR: number;
  costToolingPerPartINR: number;
  costEnergyPerPartINR: number;
  costAtcPerPartINR: number;
  totalCostPerPartINR: number;
  totalCostPerPartUSD: number;
  warningCount: number;
  overloadCount: number;
  clampCollisionCount?: number;
}

export interface OptimizationRecommendation {
  areaId: string;
  areaName: string;
  opSeq: OperationSeq;
  previousCycle: MachiningCycle;
  recommendedCycle: MachiningCycle;
  previousToolId: string;
  recommendedToolId: string;
  previousParams: CuttingParams;
  recommendedParams: CuttingParams;
  previousTimeSec: number;
  optimizedTimeSec: number;
  previousCostINR: number;
  optimizedCostINR: number;
  previousToolLifeMin: number;
  optimizedToolLifeMin: number;
  rationale: string;
}

export interface OptimizationResult {
  baseline: SetupSummary;
  optimized: SetupSummary;
  optimizedAreas: MachiningArea[];
  recommendations: OptimizationRecommendation[];
  insights: string[];
  savings: {
    cycleTimeSavedSec: number;
    cycleTimeSavedPct: number;
    costSavedPerPartINR: number;
    costSavedPct: number;
    annualSavingsINR: number;
    annualSavingsUSD: number;
    atcReduced: number;
    avgToolLifeGainPct: number;
  };
}

export interface StepParseDiagnostics {
  fileName: string;
  sourceMethod: 'occt_wasm_and_step' | 'pure_ts_step';
  entityCount: number;
  unitScale: number;
  detectedAxis: 'X' | 'Y' | 'Z';
  productName?: string;
  surfaceTypesFound: string[];
  warnings: string[];
}

export type AiTierMode = 'free_tier' | 'pro_subscription';

export interface AiUserSession {
  connected: boolean;
  tier: AiTierMode;
  userName: string;
  apiKey: string;
  preferredModel: 'gemini-2.5-flash' | 'gemini-2.5-pro';
}

export interface AiStrategyResponse {
  provider: 'gemini-live' | 'physics-heuristic-fallback';
  modelUsed: string;
  tier: AiTierMode;
  executiveSummary: string;
  clampingStrategy: string;
  controllerRecommendations: string[];
  cycleUpgrades: Array<{
    areaId?: string;
    areaName: string;
    suggestedCycle: MachiningCycle;
    vc: number;
    fz: number;
    ae: number;
    ap: number;
    reason: string;
  }>;
  estimatedSavingsNote: string;
}

export interface ProjectState {
  projectId: string;
  partNumber: string;
  partName: string;
  customerDrawingRef: string;
  componentInfo?: UploadedComponentInfo;
  stock: StockDimensions;
  clampingZones?: ClampingZone[];
  materialId: string;
  machine: MachineSpec;
  economics: EconomicsConfig;
  tools: ToolDefinition[];
  areas: MachiningArea[];
}
