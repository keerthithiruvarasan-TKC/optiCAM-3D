import { MachineSpec, ToolCategory, ToolDefinition } from './types';

export interface AssumedMachineRateBreakdown {
  capitalDepreciationINR: number;
  operatorAndLaborINR: number;
  maintenanceAndCoolantINR: number;
  floorAndOverheadINR: number;
  totalHourlyRateINR: number;
  totalHourlyRateUSD: number;
  explanation: string;
}

/**
 * Computes a realistic shop-floor Machine Hour Rate when the user chooses
 * "Auto-Assume Machine Hour Rate" instead of entering a manual number.
 */
export function estimateMachineHourlyRate(
  machine: MachineSpec,
  inrPerUsd = 84.5
): AssumedMachineRateBreakdown {
  // Base capital index from spindle count, rated kW, max RPM, and taper class
  const spindleMultiplier = 1 + (Math.max(1, machine.spindleCount) - 1) * 0.62;
  const taperFactor = machine.taper.includes('HSK')
    ? 1.22
    : machine.taper.includes('BT50')
      ? 1.18
      : 1.0;
  const speedFactor = machine.maxRPM >= 18000 ? 1.18 : machine.maxRPM >= 14000 ? 1.08 : 1.0;
  const powerFactor = Math.max(0.75, machine.ratedPowerKwS1 / 18);

  const capitalDepreciationINR = Math.round(
    780 * spindleMultiplier * taperFactor * speedFactor * powerFactor
  );
  const operatorAndLaborINR = Math.round(360 * (machine.spindleCount > 1 ? 1.15 : 1.0));
  const maintenanceAndCoolantINR = Math.round(
    240 * spindleMultiplier * (machine.taper.includes('HSK') ? 1.15 : 1.0)
  );
  const floorAndOverheadINR = Math.round(220 * spindleMultiplier);

  const totalHourlyRateINR =
    capitalDepreciationINR +
    operatorAndLaborINR +
    maintenanceAndCoolantINR +
    floorAndOverheadINR;

  return {
    capitalDepreciationINR,
    operatorAndLaborINR,
    maintenanceAndCoolantINR,
    floorAndOverheadINR,
    totalHourlyRateINR,
    totalHourlyRateUSD: Number((totalHourlyRateINR / Math.max(1, inrPerUsd)).toFixed(2)),
    explanation: `${machine.spindleCount}×Spindle ${machine.taper} (${machine.ratedPowerKwS1} kW, ${machine.maxRPM} RPM): Cap ₹${capitalDepreciationINR} + Labor ₹${operatorAndLaborINR} + Maint ₹${maintenanceAndCoolantINR} + Overhead ₹${floorAndOverheadINR}/hr`,
  };
}

/**
 * Estimates tool purchase price (INR) and usable cutting edges when the user chooses
 * "Auto-Assume Tool Cost" or adds a manual/STEP tool without vendor pricing.
 */
export function estimateToolCostAndEdges(
  tool: Pick<
    ToolDefinition,
    'category' | 'diameterMm' | 'overallLengthMm' | 'flutes' | 'grade'
  >
): { toolCostINR: number; edgesPerTool: number; rationale: string } {
  const dc = Math.max(0.5, tool.diameterMm);
  const oal = Math.max(35, tool.overallLengthMm || dc * 5);
  const lengthRatio = Math.max(1, oal / Math.max(30, dc * 5.5));
  const premiumGradeFactor = /PCD|CBN/i.test(tool.grade || '')
    ? 2.6
    : /AH725|AlTiN|Nano|TiSiN/i.test(tool.grade || '')
      ? 1.15
      : 1.0;

  let baseINR = 1800;
  let edges = 1;

  const cat: ToolCategory = tool.category;
  if (cat === 'high_feed' || cat === 'face_mill') {
    // Indexable body amortized + set of multi-edge carbide inserts
    const insertCount = Math.max(2, tool.flutes || Math.round(dc / 6));
    edges = insertCount * 4; // 4-edge double/single-sided HFM inserts (amortized per insert pack + body share)
    baseINR = (insertCount * 820 + 2200) * premiumGradeFactor;
  } else if (cat === 'threadmill') {
    edges = 1;
    baseINR = (dc <= 3 ? 3900 : 4700) * premiumGradeFactor;
  } else if (cat === 'reamer' || cat === 'boring_bar') {
    edges = cat === 'boring_bar' ? 3 : 1;
    baseINR = (1900 + dc * 160) * premiumGradeFactor;
  } else if (cat === 'tap') {
    edges = 1;
    baseINR = (1100 + dc * 120) * premiumGradeFactor;
  } else if (cat === 'formtool' || cat === 'backchamfer') {
    edges = 1;
    baseINR = 3400 * premiumGradeFactor;
  } else if (cat === 'drill') {
    edges = 2; // 1 new + 1 regrind
    baseINR = (950 + Math.pow(dc, 1.35) * 95) * lengthRatio * premiumGradeFactor;
  } else if (cat === 'chamfer') {
    edges = 2;
    baseINR = (1100 + dc * 110) * premiumGradeFactor;
  } else {
    // Solid carbide endmill / bullnose / ballnose
    // Micro tools (< Ø2 mm) carry precision grinding premium
    const microPremium = dc < 1.5 ? 2.1 : dc < 2.5 ? 1.45 : 1.0;
    edges = dc >= 8 ? 2 : 1; // Ø8+ can be reground once economically
    baseINR =
      (980 + Math.pow(dc, 1.48) * 82) * microPremium * Math.min(1.8, lengthRatio) * premiumGradeFactor;
  }

  const roundedINR = Math.round(baseINR / 50) * 50;
  return {
    toolCostINR: Math.max(450, roundedINR),
    edgesPerTool: edges,
    rationale: `Assumed ${cat.replace('_', ' ')} Ø${dc}mm (OAL ${oal}mm) → ₹${roundedINR} across ${edges} life cycle(s)`,
  };
}
