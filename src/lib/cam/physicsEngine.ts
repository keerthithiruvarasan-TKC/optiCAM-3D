import { getControllerById, getControllerNativeCycleLabel } from './controllers';
import { estimateMachineHourlyRate, estimateToolCostAndEdges } from './costEstimator';
import { getSpindleLimitsAtRpm } from './machines';
import { generateToolpath } from './toolpathGenerator';
import {
  ClampingZone,
  EconomicsConfig,
  MachineSpec,
  MachiningArea,
  MachiningCycle,
  MaterialSpec,
  OperationResult,
  OperationSeq,
  SetupSummary,
  StockDimensions,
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
    case 'face_mill_zig':
      return { forceMultiplier: 0.92, taylorLifeMultiplier: 1.32, corneringFactor: 1.04 };
    case 'adaptive_clearing':
      return { forceMultiplier: 0.9, taylorLifeMultiplier: 1.38, corneringFactor: 1.08 };
    case 'plunge_roughing':
      return { forceMultiplier: 0.94, taylorLifeMultiplier: 1.34, corneringFactor: 1.05 };
    case 'circular_bore_mill':
      return { forceMultiplier: 0.91, taylorLifeMultiplier: 1.3, corneringFactor: 1.06 };
    case 'conventional_pocket':
      return { forceMultiplier: 1.15, taylorLifeMultiplier: 0.78, corneringFactor: 1.14 };
    case 'contour_finish':
    case 'spiral_finish':
      return { forceMultiplier: 0.92, taylorLifeMultiplier: 1.25, corneringFactor: 1.06 };
    case 'rest_machining':
      return { forceMultiplier: 0.95, taylorLifeMultiplier: 1.15, corneringFactor: 1.12 };
    case 'chipbreak_drill':
      return { forceMultiplier: 1.03, taylorLifeMultiplier: 1.02, corneringFactor: 1.04 };
    case 'peck_drill':
      return { forceMultiplier: 1.05, taylorLifeMultiplier: 0.95, corneringFactor: 1.08 };
    case 'rigid_tap':
      return { forceMultiplier: 1.18, taylorLifeMultiplier: 0.85, corneringFactor: 1.05 };
    case 'helical_threadmill':
      return { forceMultiplier: 0.86, taylorLifeMultiplier: 1.35, corneringFactor: 1.09 };
    case 'ream':
      return { forceMultiplier: 0.75, taylorLifeMultiplier: 1.45, corneringFactor: 1.04 };
    case 'chamfer_2d':
    case 'back_chamfer':
      return { forceMultiplier: 0.85, taylorLifeMultiplier: 1.3, corneringFactor: 1.06 };
  }
}

function checkAreaClampOverlap(
  area: MachiningArea,
  clamps: ClampingZone[],
  toolRadiusMm: number
): ClampingZone | null {
  for (const cl of clamps) {
    if (!cl.enabled) continue;
    if (cl.opSeq !== 'ALL' && cl.opSeq !== area.opSeq) continue;
    const margin = Math.max(0, cl.keepOutMarginMm ?? 2) + toolRadiusMm;
    const ax0 = area.x - area.width / 2 - margin;
    const ax1 = area.x + area.width / 2 + margin;
    const ay0 = area.y - area.length / 2 - margin;
    const ay1 = area.y + area.length / 2 + margin;

    const cx0 = cl.x - cl.width / 2;
    const cx1 = cl.x + cl.width / 2;
    const cy0 = cl.y - cl.length / 2;
    const cy1 = cl.y + cl.length / 2;

    const xyOverlap = ax0 < cx1 && ax1 > cx0 && ay0 < cy1 && ay1 > cy0;
    const zOverlap = area.zBottom < cl.zTop && area.zTop + 1.0 > cl.zBottom;
    if (xyOverlap && zOverlap) {
      return cl;
    }
  }
  return null;
}

export function evaluateOperation(
  area: MachiningArea,
  tool: ToolDefinition,
  material: MaterialSpec,
  machine: MachineSpec,
  economics: EconomicsConfig,
  options?: {
    stock?: StockDimensions;
    clampingZones?: ClampingZone[];
  }
): OperationResult {
  const warnings: string[] = [];
  const dc = Math.max(0.4, tool.diameterMm);
  const flutes = Math.max(1, tool.flutes);
  const controller = getControllerById(economics.controllerId);

  // Stock Input Condition modifier
  const inputCond = options?.stock?.inputCondition ?? 'annealed_cold_drawn';
  let conditionForceMult = 1.0;
  let conditionLifeMult = 1.0;
  if (inputCond === 'forged_cast_scale' && area.zTop >= -0.5) {
    conditionForceMult = 1.12;
    conditionLifeMult = 0.82;
  } else if (inputCond === 'mim_as_sintered' && area.zTop >= -0.5) {
    conditionForceMult = 1.04;
    conditionLifeMult = 0.94;
  } else if (inputCond === 'aged_hardened') {
    conditionForceMult = 1.05;
    conditionLifeMult = 0.95;
  }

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

  // Radial Chip Thinning Factor (RCTF)
  let rctf = 1.0;
  const isAxialHoleCycle =
    area.cycle === 'peck_drill' ||
    area.cycle === 'chipbreak_drill' ||
    area.cycle === 'ream' ||
    area.cycle === 'rigid_tap';

  if (!isAxialHoleCycle && ae < 0.5 * dc) {
    const ratio = ae / dc;
    rctf = 1 / (2 * Math.sqrt(Math.max(0.01, ratio * (1 - ratio))));
    rctf = Math.min(3.5, Math.max(1.0, rctf));
  }

  const leadRad = ((tool.leadAngleDeg || 90) * Math.PI) / 180;
  const axialChipFactor = Math.max(0.25, Math.sin(leadRad));
  const hmMm = isAxialHoleCycle
    ? Math.max(0.015, fzCommand * axialChipFactor)
    : Math.max(0.01, (fzCommand / rctf) * axialChipFactor);

  const fzEffective = hmMm / axialChipFactor;
  const mods = getCycleThermalAndForceModifiers(area.cycle);

  const kcNmm2 =
    material.kc1_1 *
    Math.pow(Math.max(0.012, hmMm), -material.mc) *
    mods.forceMultiplier *
    conditionForceMult;

  let mrrCm3Min = 0;
  if (area.cycle === 'peck_drill' || area.cycle === 'chipbreak_drill') {
    const holeAreaMm2 = Math.PI * Math.pow(dc / 2, 2);
    feedMmMin = rpm * fzCommand;
    mrrCm3Min = (holeAreaMm2 * feedMmMin) / 1000;
  } else if (area.cycle === 'ream') {
    const allowanceAreaMm2 =
      Math.PI * (Math.pow(dc / 2, 2) - Math.pow(Math.max(0.2, dc / 2 - 0.15), 2));
    feedMmMin = rpm * fzCommand;
    mrrCm3Min = (allowanceAreaMm2 * feedMmMin) / 1000;
  } else if (area.cycle === 'rigid_tap') {
    const pitch = Math.max(0.4, area.threadPitchMm ?? fzCommand);
    feedMmMin = rpm * pitch;
    mrrCm3Min = (Math.PI * dc * 0.35 * feedMmMin) / 1000;
  } else {
    mrrCm3Min = (ae * ap * feedMmMin) / 1000;
  }

  const cuttingPowerKw = (mrrCm3Min * kcNmm2) / 60000;
  const motorPowerKw = cuttingPowerKw / Math.max(0.5, machine.efficiency);
  const torqueNm = (9550 * motorPowerKw) / Math.max(100, rpm);

  const fcNewton = effectiveVc > 0 ? (cuttingPowerKw * 60000) / effectiveVc : 0;
  const ffNewton =
    area.cycle === 'high_feed' || area.cycle === 'plunge_roughing'
      ? fcNewton * 1.15
      : isAxialHoleCycle
        ? fcNewton * 1.35
        : fcNewton * 0.55;

  const limits = getSpindleLimitsAtRpm(machine, rpm);
  const spindlePowerPct = (motorPowerKw / Math.max(0.5, limits.powerS1Kw)) * 100;
  const spindleTorquePct = (torqueNm / Math.max(1, limits.torqueS1Nm)) * 100;

  const stickoutMm =
    tool.stickoutMm ?? Math.max(12, (tool.overallLengthMm || 55) * 0.52);
  const coreDiaMm = Math.max(0.4, dc * 0.78);
  const momentI = (Math.PI * Math.pow(coreDiaMm, 4)) / 64;
  const youngsE = 600000;
  const radialForceN =
    area.cycle === 'high_feed' || area.cycle === 'plunge_roughing'
      ? fcNewton * 0.28
      : fcNewton * 0.75;
  const deflectionUm =
    ((radialForceN * Math.pow(stickoutMm, 3)) / (3 * youngsE * momentI)) * 1000;

  let predictedRaUm = 0.85;
  if (area.cycle === 'contour_finish' || area.cycle === 'spiral_finish') {
    const toolNose = Math.max(0.2, tool.cornerRadiusMm || dc * 0.15);
    predictedRaUm = Math.max(0.25, ((fzEffective * fzEffective) / (32 * toolNose)) * 1000 + 0.32);
  } else if (area.cycle === 'ream') {
    predictedRaUm = 0.45;
  } else if (area.cycle === 'high_feed' || area.cycle === 'plunge_roughing') {
    predictedRaUm = 1.65;
  } else if (area.cycle === 'trochoidal_hem' || area.cycle === 'adaptive_clearing') {
    predictedRaUm = 1.35;
  } else if (area.cycle === 'conventional_pocket') {
    predictedRaUm = 1.95;
  } else {
    predictedRaUm = 0.95;
  }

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
  const taylorToolLifeMin = Math.max(
    1.5,
    Math.min(
      240,
      (baseTaylor *
        hmFactor *
        apFactor *
        mods.taylorLifeMultiplier *
        conditionLifeMult *
        coolantBonus) /
        3.2
    )
  );

  const tp = generateToolpath(
    area,
    tool,
    feedMmMin,
    machine.rapidFeedMmMin,
    options?.stock
  );

  // Controller High-Speed Look-Ahead smoothing factor applies to high-density cycles
  const hsmApplies =
    area.cycle === 'trochoidal_hem' ||
    area.cycle === 'adaptive_clearing' ||
    area.cycle === 'spiral_finish' ||
    area.cycle === 'high_feed';
  const effectiveCorneringFactor = hsmApplies
    ? mods.corneringFactor * controller.lookAheadCorneringFactor
    : mods.corneringFactor;

  const cuttingTimeSec =
    ((tp.cutLengthMm * effectiveCorneringFactor) / Math.max(1, feedMmMin)) * 60;
  const rampTimeSec = (tp.rampLengthMm / Math.max(1, feedMmMin * 0.55)) * 60;
  const linkTimeSec =
    (tp.linkLengthMm /
      Math.max(
        1,
        Math.min(machine.rapidFeedMmMin * 0.45, Math.max(feedMmMin * 2.2, 3500))
      )) *
    60;
  const rapidTimeSec = (tp.rapidLengthMm / Math.max(1000, machine.rapidFeedMmMin)) * 60;
  const totalOpTimeSec = cuttingTimeSec + rampTimeSec + linkTimeSec + rapidTimeSec;

  // Support Auto-Assumed vs Manual Machine Hour Rate & Tool Cost
  const effectiveMachineRateINR =
    economics.machineRateMode === 'assumed'
      ? estimateMachineHourlyRate(machine, economics.inrPerUsd).totalHourlyRateINR
      : economics.machineRateINRPerHr;

  const useAssumedTool =
    economics.toolCostMode === 'assumed' ||
    tool.costMode === 'assumed' ||
    !tool.toolCostINR;
  const assumedTool = useAssumedTool ? estimateToolCostAndEdges(tool) : null;
  const effectiveToolCostINR = assumedTool ? assumedTool.toolCostINR : tool.toolCostINR;
  const effectiveEdges = assumedTool ? assumedTool.edgesPerTool : Math.max(1, tool.edgesPerTool);

  const spindleDivisor = Math.max(1, machine.spindleCount);
  const effectiveCutMin = (cuttingTimeSec + rampTimeSec) / 60;
  const costMachineINR =
    ((totalOpTimeSec / 3600) * effectiveMachineRateINR) / spindleDivisor;
  const edgeLifeMin = Math.max(2, taylorToolLifeMin);
  const costPerEdgeINR = effectiveToolCostINR / effectiveEdges;
  const costToolingINR = (effectiveCutMin / edgeLifeMin) * costPerEdgeINR;
  const costEnergyINR =
    motorPowerKw * (totalOpTimeSec / 3600) * economics.electricityINRPerKwh;
  const costTotalINR = costMachineINR + costToolingINR + costEnergyINR;

  let status: 'ok' | 'warning' | 'overload' = 'ok';
  let clampCollision = false;

  // Check Clamping Collision & Workholding Rigidity
  if (options?.clampingZones && options.clampingZones.length > 0) {
    const hitClamp = checkAreaClampOverlap(area, options.clampingZones, dc / 2);
    if (hitClamp) {
      clampCollision = true;
      status = 'overload';
      warnings.push(
        `CLAMP COLLISION: Toolpath intersects "${hitClamp.name}" (${hitClamp.clampType} + ${hitClamp.keepOutMarginMm}mm safety zone)! Relocate clamp or split setup.`
      );
    }
    const activeClamps = options.clampingZones.filter(
      (c) => c.enabled && (c.opSeq === 'ALL' || c.opSeq === area.opSeq)
    );
    const hasLightClamp = activeClamps.some((c) => c.rigidity === 'light_thinwall');
    if (hasLightClamp && fcNewton > 320 && area.cycle !== 'plunge_roughing') {
      if (status === 'ok') status = 'warning';
      warnings.push(
        `Cutting force (${Math.round(fcNewton)} N) risks part slip/chatter on light thin-wall clamping; switch to Plunge Roughing or light-ae Trochoidal HEM.`
      );
    }
  }

  if (spindlePowerPct > 100 || spindleTorquePct > 100) {
    status = 'overload';
    warnings.push(
      `Spindle overload: ${spindlePowerPct.toFixed(0)}% Power / ${spindleTorquePct.toFixed(0)}% Torque exceeds S1 envelope.`
    );
  } else if (
    spindlePowerPct > economics.safetyMarginPct ||
    spindleTorquePct > economics.safetyMarginPct
  ) {
    if (status === 'ok') status = 'warning';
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

  if (area.cycle === 'rigid_tap' && material.hardnessHRC >= 38) {
    if (status === 'ok') status = 'warning';
    warnings.push(
      `Rigid tapping in ${material.hardnessHRC} HRC ${material.name} carries high tap-breakage risk; switch to Helical Thread Milling.`
    );
  }

  if (
    (area.cycle === 'contour_finish' ||
      area.cycle === 'spiral_finish' ||
      area.cycle === 'ream') &&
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

  if (area.cycle === 'conventional_pocket' && (material.isoGroup === 'M' || material.isoGroup === 'S' || material.isoGroup === 'H')) {
    if (status === 'ok') status = 'warning';
    warnings.push(
      `Conventional pocketing causes heat & work hardening in ${material.name}; switch to Trochoidal HEM or High-Feed.`
    );
  }

  return {
    areaId: area.id,
    areaName: area.name,
    opSeq: area.opSeq,
    toolId: tool.id,
    toolName: tool.name,
    cycle: area.cycle,
    controllerCycleCode: getControllerNativeCycleLabel(controller.id, area.cycle),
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
    clampCollision,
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
  opFilter: OperationSeq | 'ALL' = 'ALL',
  extra?: {
    stock?: StockDimensions;
    clampingZones?: ClampingZone[];
  }
): SetupSummary {
  const toolMap = new Map(tools.map((t) => [t.id, t]));
  const activeAreas = areas.filter(
    (a) => a.enabled && (opFilter === 'ALL' || a.opSeq === opFilter)
  );

  const operations: OperationResult[] = [];
  for (const area of activeAreas) {
    const tool = toolMap.get(area.assignedToolId) ?? tools[0];
    if (!tool) continue;
    operations.push(evaluateOperation(area, tool, material, machine, economics, extra));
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
  let clampCollisionCount = 0;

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
    if (op.clampCollision) clampCollisionCount++;

    if (op.toolId !== lastToolId) {
      atcCount++;
      lastToolId = op.toolId;
    }
  }

  const effectiveMachineRateINR =
    economics.machineRateMode === 'assumed'
      ? estimateMachineHourlyRate(machine, economics.inrPerUsd).totalHourlyRateINR
      : economics.machineRateINRPerHr;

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
  const partsPer8HrShift = partsPerHour * 8 * 0.88;

  const nonCuttingMachineCostINR =
    (((atcTimeSec + indexTimeSec + loadUnloadTimeSec) / 3600) *
      effectiveMachineRateINR) /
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
    controllerId: economics.controllerId ?? 'siemens_840d',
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
      (((atcTimeSec / 3600) * effectiveMachineRateINR) / spindleDivisor).toFixed(2)
    ),
    totalCostPerPartINR: Number(totalCostPerPartINR.toFixed(2)),
    totalCostPerPartUSD: Number((totalCostPerPartINR / economics.inrPerUsd).toFixed(3)),
    warningCount,
    overloadCount,
    clampCollisionCount,
  };
}
