import { getSpindleLimitsAtRpm } from './machines';
import { generateToolpath } from './toolpathGenerator';
import {
  EconomicsConfig,
  MachineSpec,
  MachiningArea,
  MachiningCycle,
  MaterialSpec,
  OperationResult,
  OperationSeq,
  SetupSummary,
  ToolDefinition,
} from './types';

function getCycleThermalAndForceModifiers(cycle: MachiningCycle): {
  forceMultiplier: number;
  taylorLifeMultiplier: number;
  corneringFactor: number;
} {
  switch (cycle) {
    case 'trochoidal_hem':
      return { forceMultiplier: 0.88, taylorLifeMultiplier: 1.55, corneringFactor: 1.07 };
    case 'high_feed':
      return { forceMultiplier: 0.84, taylorLifeMultiplier: 1.42, corneringFactor: 1.05 };
    case 'adaptive_clearing':
      return { forceMultiplier: 0.90, taylorLifeMultiplier: 1.38, corneringFactor: 1.08 };
    case 'conventional_pocket':
      return { forceMultiplier: 1.15, taylorLifeMultiplier: 0.78, corneringFactor: 1.14 };
    case 'contour_finish':
    case 'spiral_finish':
      return { forceMultiplier: 0.92, taylorLifeMultiplier: 1.25, corneringFactor: 1.06 };
    case 'rest_machining':
      return { forceMultiplier: 0.95, taylorLifeMultiplier: 1.15, corneringFactor: 1.12 };
    case 'peck_drill':
      return { forceMultiplier: 1.05, taylorLifeMultiplier: 0.95, corneringFactor: 1.08 };
    case 'helical_threadmill':
      return { forceMultiplier: 0.86, taylorLifeMultiplier: 1.35, corneringFactor: 1.09 };
    case 'ream':
      return { forceMultiplier: 0.75, taylorLifeMultiplier: 1.45, corneringFactor: 1.04 };
    case 'chamfer_2d':
    case 'back_chamfer':
      return { forceMultiplier: 0.85, taylorLifeMultiplier: 1.30, corneringFactor: 1.06 };
  }
}

export function evaluateOperation(
  area: MachiningArea,
  tool: ToolDefinition,
  material: MaterialSpec,
  machine: MachineSpec,
  economics: EconomicsConfig
): OperationResult {
  const warnings: string[] = [];
  const dc = Math.max(0.4, tool.diameterMm);
  const flutes = Math.max(1, tool.flutes);

  // Determine RPM & Feed (accounting for explicit overrides if present)
  const rawVc = area.params.vc;
  let rpm = tool.overrideRpm
    ? tool.overrideRpm
    : Math.round((1000 * rawVc) / (Math.PI * dc));
  rpm = Math.max(120, Math.min(machine.maxRPM, rpm));

  if ((1000 * rawVc) / (Math.PI * dc) > machine.maxRPM) {
    warnings.push(
      `Requested Vc=${rawVc} m/min requires ${Math.round((1000 * rawVc) / (Math.PI * dc))} RPM, clamped to machine max ${machine.maxRPM} RPM.`
    );
  }

  const effectiveVc = (Math.PI * dc * rpm) / 1000;

  let fzCommand = area.params.fz;
  let feedMmMin = rpm * flutes * fzCommand;
  if (tool.overrideFeed && area.cycle === 'high_feed' && tool.id.includes('op30-t1')) {
    feedMmMin = tool.overrideFeed;
    fzCommand = feedMmMin / (rpm * flutes);
  }

  const ae = Math.max(0.05, Math.min(dc, area.params.ae));
  const ap = Math.max(0.05, area.params.ap);

  // Radial Chip Thinning Factor (RCTF) + Lead Angle Chip Thinning
  let rctf = 1.0;
  if (
    area.cycle !== 'peck_drill' &&
    area.cycle !== 'ream' &&
    ae < 0.5 * dc
  ) {
    const ratio = ae / dc;
    rctf = 1 / (2 * Math.sqrt(Math.max(0.01, ratio * (1 - ratio))));
    rctf = Math.min(3.5, Math.max(1.0, rctf));
  }

  const leadRad = ((tool.leadAngleDeg || 90) * Math.PI) / 180;
  const axialChipFactor = Math.max(0.25, Math.sin(leadRad));
  const hmMm =
    area.cycle === 'peck_drill' || area.cycle === 'ream'
      ? Math.max(0.015, fzCommand * axialChipFactor)
      : Math.max(0.01, (fzCommand / rctf) * axialChipFactor);

  const fzEffective = hmMm / axialChipFactor;

  const mods = getCycleThermalAndForceModifiers(area.cycle);

  // Kienzle specific cutting force kc = kc1.1 * hm^(-mc) * cycleMod
  const kcNmm2 =
    material.kc1_1 * Math.pow(Math.max(0.012, hmMm), -material.mc) * mods.forceMultiplier;

  // Material Removal Rate Q (cm^3/min)
  let mrrCm3Min = 0;
  if (area.cycle === 'peck_drill') {
    const holeAreaMm2 = Math.PI * Math.pow(dc / 2, 2);
    const drillFeedMmMin = rpm * fzCommand; // fz treated as fn (mm/rev) or flutes*fz
    feedMmMin = drillFeedMmMin;
    mrrCm3Min = (holeAreaMm2 * drillFeedMmMin) / 1000;
  } else if (area.cycle === 'ream') {
    const allowanceAreaMm2 =
      Math.PI * (Math.pow(dc / 2, 2) - Math.pow(Math.max(0.2, dc / 2 - 0.15), 2));
    feedMmMin = rpm * fzCommand;
    mrrCm3Min = (allowanceAreaMm2 * feedMmMin) / 1000;
  } else {
    mrrCm3Min = (ae * ap * feedMmMin) / 1000;
  }

  // Cutting Power Pc (kW) = (Q * kc) / 60,000
  const cuttingPowerKw = (mrrCm3Min * kcNmm2) / 60000;
  const motorPowerKw = cuttingPowerKw / Math.max(0.5, machine.efficiency);

  // Spindle Torque Mc (Nm) = (9550 * P_motor) / n
  const torqueNm = (9550 * motorPowerKw) / Math.max(100, rpm);

  // Tangential Cutting Force Fc (N) and Feed/Radial Force Ff (N)
  const fcNewton =
    effectiveVc > 0 ? (cuttingPowerKw * 60000) / effectiveVc : 0;
  const ffNewton =
    area.cycle === 'high_feed'
      ? fcNewton * 1.15 // axial thrust component for high-feed
      : area.cycle === 'peck_drill'
        ? fcNewton * 1.35
        : fcNewton * 0.55;

  // Machine Envelope Check
  const limits = getSpindleLimitsAtRpm(machine, rpm);
  const spindlePowerPct = (motorPowerKw / Math.max(0.5, limits.powerS1Kw)) * 100;
  const spindleTorquePct = (torqueNm / Math.max(1, limits.torqueS1Nm)) * 100;

  // Carbide Cantilever Deflection (um)
  const stickoutMm = Math.max(12, (tool.overallLengthMm || 55) * 0.52);
  const coreDiaMm = Math.max(0.4, dc * 0.78);
  const momentI = (Math.PI * Math.pow(coreDiaMm, 4)) / 64;
  const youngsE = 600000; // N/mm^2 (600 GPa solid carbide)
  const radialForceN = area.cycle === 'high_feed' ? fcNewton * 0.35 : fcNewton * 0.75;
  const deflectionUm =
    ((radialForceN * Math.pow(stickoutMm, 3)) / (3 * youngsE * momentI)) * 1000;

  // Predicted Surface Finish Ra (um)
  let predictedRaUm = 0.85;
  if (area.cycle === 'contour_finish' || area.cycle === 'spiral_finish') {
    const fzFinish = fzEffective;
    const toolNose = Math.max(0.2, tool.cornerRadiusMm || dc * 0.15);
    predictedRaUm = Math.max(0.25, ((fzFinish * fzFinish) / (32 * toolNose)) * 1000 + 0.32);
  } else if (area.cycle === 'ream') {
    predictedRaUm = 0.45;
  } else if (area.cycle === 'high_feed') {
    predictedRaUm = 1.65;
  } else if (area.cycle === 'trochoidal_hem' || area.cycle === 'adaptive_clearing') {
    predictedRaUm = 1.35;
  } else if (area.cycle === 'conventional_pocket') {
    predictedRaUm = 1.95;
  } else {
    predictedRaUm = 0.95;
  }

  // Extended Taylor Tool Life (minutes)
  // T = (C / Vc)^(1/n) * (hm_ref / hm)^alpha * (ap_ref / ap)^beta * cycleThermalMult * coolantBonus
  const hmRef = material.defaultHm[area.cycle] || 0.05;
  const apRef = area.cycle === 'high_feed' ? 0.45 : Math.max(0.5, dc * 0.5);
  const coolantBonus = area.params.coolantPressureBar >= 40 ? 1.18 : 1.0;

  const vcRatio = Math.max(0.2, material.taylorC / Math.max(5, effectiveVc));
  const baseTaylor = Math.pow(vcRatio, 1 / material.taylorN);
  const hmFactor = Math.pow(
    Math.max(0.35, Math.min(2.5, hmRef / Math.max(0.01, hmMm))),
    material.taylorAlpha
  );
  const apFactor = Math.pow(
    Math.max(0.4, Math.min(2.2, apRef / Math.max(0.1, ap))),
    material.taylorBeta
  );
  // Scale so recommended Vc yields ~45-70 min in 17-4 PH H900
  const taylorToolLifeMin = Math.max(
    1.5,
    Math.min(
      240,
      (baseTaylor * hmFactor * apFactor * mods.taylorLifeMultiplier * coolantBonus) / 3.2
    )
  );

  // Generate 3D Toolpath & exact geometric lengths
  const tp = generateToolpath(area, tool, feedMmMin, machine.rapidFeedMmMin);
  const cuttingTimeSec =
    ((tp.cutLengthMm * mods.corneringFactor) / Math.max(1, feedMmMin)) * 60;
  const rampTimeSec =
    (tp.rampLengthMm / Math.max(1, feedMmMin * 0.55)) * 60;
  const linkTimeSec =
    (tp.linkLengthMm / Math.max(1, Math.min(machine.rapidFeedMmMin * 0.45, Math.max(feedMmMin * 2.2, 3500)))) * 60;
  const rapidTimeSec =
    (tp.rapidLengthMm / Math.max(1000, machine.rapidFeedMmMin)) * 60;
  const totalOpTimeSec = cuttingTimeSec + rampTimeSec + linkTimeSec + rapidTimeSec;

  // Cost Calculation (per part; note twin-spindle amortizes machine cycle time!)
  const spindleDivisor = Math.max(1, machine.spindleCount);
  const effectiveCutMin = (cuttingTimeSec + rampTimeSec) / 60;
  const costMachineINR =
    ((totalOpTimeSec / 3600) * economics.machineRateINRPerHr) / spindleDivisor;
  const edgeLifeMin = Math.max(2, taylorToolLifeMin);
  const costPerEdgeINR = tool.toolCostINR / Math.max(1, tool.edgesPerTool);
  const costToolingINR = (effectiveCutMin / edgeLifeMin) * costPerEdgeINR;
  const costEnergyINR =
    ((motorPowerKw * (totalOpTimeSec / 3600)) * economics.electricityINRPerKwh);
  const costTotalINR = costMachineINR + costToolingINR + costEnergyINR;

  // Engineering Warnings & Overload Checks
  let status: 'ok' | 'warning' | 'overload' = 'ok';

  if (spindlePowerPct > 100 || spindleTorquePct > 100) {
    status = 'overload';
    warnings.push(
      `Spindle overload: ${spindlePowerPct.toFixed(0)}% Power / ${spindleTorquePct.toFixed(0)}% Torque exceeds S1 envelope.`
    );
  } else if (spindlePowerPct > economics.safetyMarginPct || spindleTorquePct > economics.safetyMarginPct) {
    status = 'warning';
    warnings.push(
      `High spindle load (${Math.max(spindlePowerPct, spindleTorquePct).toFixed(0)}% > ${economics.safetyMarginPct}% safety limit).`
    );
  }

  if (taylorToolLifeMin < economics.minToolLifeMin) {
    if (status === 'ok') status = 'warning';
    warnings.push(
      `Short tool life (${taylorToolLifeMin.toFixed(1)} min < ${economics.minToolLifeMin} min target) — thermal wear risk in ${material.name}.`
    );
  }

  if (
    material.id.includes('17-4ph') &&
    effectiveVc > material.recommendedVc[area.cycle] * 1.45
  ) {
    status = 'overload';
    warnings.push(
      `Excessive surface speed (${effectiveVc.toFixed(0)} m/min) for ${material.name}! Severe edge chipping / built-up thermal failure.`
    );
  }

  if (
    (area.cycle === 'contour_finish' || area.cycle === 'spiral_finish' || area.cycle === 'ream') &&
    deflectionUm > area.toleranceMm * 1000 * 0.45
  ) {
    if (status === 'ok') status = 'warning';
    warnings.push(
      `Tool deflection ${deflectionUm.toFixed(1)} µm approaches ${(area.toleranceMm * 1000).toFixed(0)} µm tolerance band.`
    );
  }

  if (
    (area.cycle === 'contour_finish' || area.cycle === 'spiral_finish') &&
    predictedRaUm > area.targetRaUm
  ) {
    if (status === 'ok') status = 'warning';
    warnings.push(
      `Predicted finish Ra ${predictedRaUm.toFixed(2)} µm exceeds target ${area.targetRaUm.toFixed(2)} µm.`
    );
  }

  if (area.cycle === 'conventional_pocket' && material.isoGroup === 'M') {
    if (status === 'ok') status = 'warning';
    warnings.push(
      `Conventional slotting/pocketing causes high heat & work hardening in ${material.name}; switch to Trochoidal HEM or High-Feed.`
    );
  }

  return {
    areaId: area.id,
    areaName: area.name,
    opSeq: area.opSeq,
    toolId: tool.id,
    toolName: tool.name,
    cycle: area.cycle,
    rpm,
    effectiveVc: Number(effectiveVc.toFixed(1)),
    fzCommand: Number(fzCommand.toFixed(4)),
    fzEffective: Number(fzEffective.toFixed(4)),
    hmMm: Number(hmMm.toFixed(4)),
    rctf: Number(rctf.toFixed(2)),
    feedMmMin: Math.round(feedMmMin),
    mrrCm3Min: Number(mrrCm3Min.toFixed(2)),
    kcNmm2: Math.round(kcNmm2),
    fcNewton: Math.round(fcNewton),
    ffNewton: Math.round(ffNewton),
    cuttingPowerKw: Number(cuttingPowerKw.toFixed(2)),
    motorPowerKw: Number(motorPowerKw.toFixed(2)),
    torqueNm: Number(torqueNm.toFixed(2)),
    spindlePowerPct: Number(spindlePowerPct.toFixed(1)),
    spindleTorquePct: Number(spindleTorquePct.toFixed(1)),
    deflectionUm: Number(deflectionUm.toFixed(1)),
    predictedRaUm: Number(predictedRaUm.toFixed(2)),
    taylorToolLifeMin: Number(taylorToolLifeMin.toFixed(1)),
    cuttingTimeSec: Number(cuttingTimeSec.toFixed(1)),
    rampTimeSec: Number(rampTimeSec.toFixed(1)),
    linkTimeSec: Number(linkTimeSec.toFixed(1)),
    rapidTimeSec: Number(rapidTimeSec.toFixed(1)),
    totalOpTimeSec: Number(totalOpTimeSec.toFixed(1)),
    removedVolumeCm3: tp.removedVolumeCm3,
    pathLengthMm: Number((tp.cutLengthMm + tp.rampLengthMm + tp.linkLengthMm).toFixed(1)),
    costMachineINR: Number(costMachineINR.toFixed(2)),
    costToolingINR: Number(costToolingINR.toFixed(2)),
    costEnergyINR: Number(costEnergyINR.toFixed(2)),
    costTotalINR: Number(costTotalINR.toFixed(2)),
    warnings,
    status,
    segments: tp.segments,
  };
}

export function evaluateSetup(
  areas: MachiningArea[],
  tools: ToolDefinition[],
  material: MaterialSpec,
  machine: MachineSpec,
  economics: EconomicsConfig,
  opFilter: OperationSeq | 'ALL' = 'ALL'
): SetupSummary {
  const toolMap = new Map(tools.map((t) => [t.id, t]));
  const activeAreas = areas.filter(
    (a) => a.enabled && (opFilter === 'ALL' || a.opSeq === opFilter)
  );

  const operations: OperationResult[] = [];
  for (const area of activeAreas) {
    const tool = toolMap.get(area.assignedToolId) ?? tools[0];
    if (!tool) continue;
    operations.push(evaluateOperation(area, tool, material, machine, economics));
  }

  let cuttingTimeSec = 0;
  let rampTimeSec = 0;
  let linkTimeSec = 0;
  let rapidTimeSec = 0;
  let peakPowerKw = 0;
  let peakPowerPct = 0;
  let peakTorqueNm = 0;
  let peakTorquePct = 0;
  let totalRemovedVolumeCm3 = 0;
  let costMachinePerPartINR = 0;
  let costToolingPerPartINR = 0;
  let costEnergyPerPartINR = 0;
  let warningCount = 0;
  let overloadCount = 0;

  let atcCount = 0;
  let lastToolId: string | null = null;
  const distinctOps = new Set<OperationSeq>();

  for (const op of operations) {
    distinctOps.add(op.opSeq);
    cuttingTimeSec += op.cuttingTimeSec;
    rampTimeSec += op.rampTimeSec;
    linkTimeSec += op.linkTimeSec;
    rapidTimeSec += op.rapidTimeSec;
    totalRemovedVolumeCm3 += op.removedVolumeCm3;
    costMachinePerPartINR += op.costMachineINR;
    costToolingPerPartINR += op.costToolingINR;
    costEnergyPerPartINR += op.costEnergyINR;

    if (op.motorPowerKw > peakPowerKw) peakPowerKw = op.motorPowerKw;
    if (op.spindlePowerPct > peakPowerPct) peakPowerPct = op.spindlePowerPct;
    if (op.torqueNm > peakTorqueNm) peakTorqueNm = op.torqueNm;
    if (op.spindleTorquePct > peakTorquePct) peakTorquePct = op.spindleTorquePct;

    if (op.status === 'warning') warningCount++;
    if (op.status === 'overload') overloadCount++;

    if (op.toolId !== lastToolId) {
      atcCount++;
      lastToolId = op.toolId;
    }
  }

  const spindleDivisor = Math.max(1, machine.spindleCount);
  const atcTimeSec = atcCount * machine.atcTimeSec;
  const indexTimeSec =
    operations.length > 0 ? Math.max(1, distinctOps.size) * machine.indexTimeSec : 0;
  const loadUnloadTimeSec = operations.length > 0 ? machine.loadUnloadTimeSec : 0;

  const totalMachineCycleTimeSec =
    cuttingTimeSec +
    rampTimeSec +
    linkTimeSec +
    rapidTimeSec +
    atcTimeSec +
    indexTimeSec +
    loadUnloadTimeSec;

  const effectivePartCycleTimeSec = totalMachineCycleTimeSec / spindleDivisor;
  const partsPerHour =
    effectivePartCycleTimeSec > 0 ? 3600 / effectivePartCycleTimeSec : 0;
  const partsPer8HrShift = partsPerHour * 8 * 0.88; // 88% OEE utilization

  const nonCuttingMachineCostINR =
    (((atcTimeSec + indexTimeSec + loadUnloadTimeSec) / 3600) *
      economics.machineRateINRPerHr) /
    spindleDivisor;

  const totalCostPerPartINR =
    costMachinePerPartINR +
    nonCuttingMachineCostINR +
    costToolingPerPartINR +
    costEnergyPerPartINR;

  const cutMinutes = Math.max(0.01, (cuttingTimeSec + rampTimeSec) / 60);
  const avgMrrCm3Min = totalRemovedVolumeCm3 / cutMinutes;

  return {
    opSeq: opFilter,
    materialId: material.id,
    machineId: machine.id,
    operations,
    cuttingTimeSec: Number(cuttingTimeSec.toFixed(1)),
    rampTimeSec: Number(rampTimeSec.toFixed(1)),
    linkTimeSec: Number(linkTimeSec.toFixed(1)),
    rapidTimeSec: Number(rapidTimeSec.toFixed(1)),
    atcCount,
    atcTimeSec: Number(atcTimeSec.toFixed(1)),
    indexTimeSec: Number(indexTimeSec.toFixed(1)),
    loadUnloadTimeSec: Number(loadUnloadTimeSec.toFixed(1)),
    totalMachineCycleTimeSec: Number(totalMachineCycleTimeSec.toFixed(1)),
    effectivePartCycleTimeSec: Number(effectivePartCycleTimeSec.toFixed(1)),
    partsPerHour: Number(partsPerHour.toFixed(1)),
    partsPer8HrShift: Math.round(partsPer8HrShift),
    peakPowerKw: Number(peakPowerKw.toFixed(2)),
    peakPowerPct: Number(peakPowerPct.toFixed(1)),
    peakTorqueNm: Number(peakTorqueNm.toFixed(2)),
    peakTorquePct: Number(peakTorquePct.toFixed(1)),
    avgMrrCm3Min: Number(avgMrrCm3Min.toFixed(2)),
    totalRemovedVolumeCm3: Number(totalRemovedVolumeCm3.toFixed(2)),
    costMachinePerPartINR: Number((costMachinePerPartINR + nonCuttingMachineCostINR).toFixed(2)),
    costToolingPerPartINR: Number(costToolingPerPartINR.toFixed(2)),
    costEnergyPerPartINR: Number(costEnergyPerPartINR.toFixed(2)),
    costAtcPerPartINR: Number(
      (((atcTimeSec / 3600) * economics.machineRateINRPerHr) / spindleDivisor).toFixed(2)
    ),
    totalCostPerPartINR: Number(totalCostPerPartINR.toFixed(2)),
    totalCostPerPartUSD: Number((totalCostPerPartINR / economics.inrPerUsd).toFixed(3)),
    warningCount,
    overloadCount,
  };
}
