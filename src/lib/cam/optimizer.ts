import { getControllerById } from './controllers';
import { evaluateOperation, evaluateSetup } from './physicsEngine';
import {
  ClampingZone,
  CuttingParams,
  EconomicsConfig,
  MachineSpec,
  MachiningArea,
  MachiningCycle,
  MaterialSpec,
  OptimizationRecommendation,
  OptimizationResult,
  OperationSeq,
  StockDimensions,
  ToolDefinition,
} from './types';

function getCandidateCycles(
  area: MachiningArea,
  tool: ToolDefinition,
  material: MaterialSpec
): MachiningCycle[] {
  switch (area.featureType) {
    case 'face':
      return tool.category === 'high_feed'
        ? ['high_feed', 'face_mill_zig']
        : ['high_feed', 'face_mill_zig', 'adaptive_clearing'];
    case 'pocket':
    case 'slot':
      if (area.shape === 'circle') {
        return ['circular_bore_mill', 'trochoidal_hem', 'adaptive_clearing'];
      }
      return tool.category === 'high_feed'
        ? ['high_feed', 'adaptive_clearing', 'plunge_roughing']
        : ['trochoidal_hem', 'adaptive_clearing', 'plunge_roughing'];
    case 'contour':
      if (area.cycle === 'rest_machining') return ['rest_machining'];
      if (area.cycle === 'adaptive_clearing' || area.cycle === 'trochoidal_hem') {
        return ['trochoidal_hem', 'adaptive_clearing', 'contour_finish'];
      }
      return ['contour_finish', 'spiral_finish'];
    case 'hole':
      return area.cycle === 'ream'
        ? ['ream']
        : ['chipbreak_drill', 'peck_drill'];
    case 'thread':
      return material.hardnessHRC >= 36
        ? ['helical_threadmill']
        : ['helical_threadmill', 'rigid_tap'];
    case 'chamfer':
      return area.cycle === 'back_chamfer' ? ['back_chamfer'] : ['chamfer_2d'];
  }
}

function getSearchGridForCycle(
  area: MachiningArea,
  tool: ToolDefinition,
  cycle: MachiningCycle,
  material: MaterialSpec
): CuttingParams[] {
  const dc = Math.max(0.5, tool.diameterMm);
  const recVc = material.recommendedVc[cycle] || 80;
  const recHm = material.defaultHm[cycle] || 0.045;
  const depth = Math.max(0.2, area.zTop - area.zBottom);

  const vcSteps = [recVc * 0.85, recVc, recVc * 1.15, recVc * 1.28];
  const fzMultipliers = [0.9, 1.05, 1.22];

  const candidates: CuttingParams[] = [];

  for (const vc of vcSteps) {
    for (const fm of fzMultipliers) {
      let ae = area.params.ae;
      let ap = area.params.ap;
      let fz = recHm * fm;

      if (cycle === 'trochoidal_hem') {
        const aeOptions = [dc * 0.09, dc * 0.13];
        for (const aeOpt of aeOptions) {
          ap = Math.min(depth, Math.min(tool.fluteLengthMm * 0.88, Math.max(1.2, dc * 1.35)));
          const rctfApprox = 1 / (2 * Math.sqrt((aeOpt / dc) * (1 - aeOpt / dc)));
          fz = Number((recHm * fm * Math.min(2.4, rctfApprox)).toFixed(4));
          candidates.push({
            vc: Math.round(vc),
            fz,
            ae: Number(aeOpt.toFixed(2)),
            ap: Number(ap.toFixed(2)),
            coolantPressureBar: Math.max(40, area.params.coolantPressureBar),
            previousToolDiaMm: area.params.previousToolDiaMm,
          });
        }
        continue;
      }

      if (cycle === 'high_feed' || cycle === 'face_mill_zig') {
        ae = Number((dc * 0.68).toFixed(2));
        ap = Number(
          Math.min(
            depth,
            cycle === 'high_feed'
              ? tool.category === 'high_feed'
                ? 0.55
                : 0.4
              : 1.0
          ).toFixed(2)
        );
        fz = Number((recHm * fm * (cycle === 'high_feed' ? 1.5 : 1.1)).toFixed(4));
      } else if (cycle === 'plunge_roughing') {
        ae = Number((dc * 0.32).toFixed(2));
        ap = depth;
        fz = Number((recHm * fm).toFixed(4));
      } else if (cycle === 'circular_bore_mill') {
        ae = Number((dc * 0.22).toFixed(2));
        ap = Number(Math.min(depth, Math.max(0.8, dc * 0.35)).toFixed(2));
        fz = Number((recHm * fm * 1.2).toFixed(4));
      } else if (cycle === 'adaptive_clearing') {
        ae = Number((dc * 0.18).toFixed(2));
        ap = Number(Math.min(depth, Math.max(1.0, dc * 0.9)).toFixed(2));
        fz = Number((recHm * fm * 1.35).toFixed(4));
      } else if (cycle === 'contour_finish' || cycle === 'spiral_finish') {
        ae = Number(Math.min(0.35, dc * 0.08).toFixed(2));
        ap = Number(Math.min(depth, Math.max(0.8, dc * 0.85)).toFixed(2));
        fz = Number((recHm * fm).toFixed(4));
      } else if (cycle === 'peck_drill' || cycle === 'chipbreak_drill' || cycle === 'ream') {
        ae = dc;
        ap = depth;
        fz = Number((recHm * fm).toFixed(4));
      } else if (cycle === 'helical_threadmill' || cycle === 'rigid_tap') {
        ae = Number((dc * 0.25).toFixed(2));
        ap = depth;
        fz = Number((recHm * fm).toFixed(4));
      } else {
        ae = Number(Math.min(dc * 0.3, area.params.ae).toFixed(2));
        ap = Number(Math.min(depth, Math.max(0.4, area.params.ap)).toFixed(2));
        fz = Number((recHm * fm).toFixed(4));
      }

      candidates.push({
        vc: Math.round(vc),
        fz,
        ae,
        ap,
        coolantPressureBar: Math.max(35, area.params.coolantPressureBar),
        previousToolDiaMm: area.params.previousToolDiaMm,
      });
    }
  }

  return candidates;
}

export function runLeastCostOptimizer(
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
): OptimizationResult {
  const baseline = evaluateSetup(
    areas,
    tools,
    material,
    machine,
    economics,
    opFilter,
    extra
  );
  const toolMap = new Map(tools.map((t) => [t.id, t]));
  const recommendations: OptimizationRecommendation[] = [];
  const controller = getControllerById(economics.controllerId);

  const updatedAreas: MachiningArea[] = areas.map((area) => {
    if (!area.enabled || (opFilter !== 'ALL' && area.opSeq !== opFilter)) {
      return { ...area };
    }

    const currentTool = toolMap.get(area.assignedToolId) ?? tools[0];
    if (!currentTool) return { ...area };

    const cleanTool: ToolDefinition = {
      ...currentTool,
      overrideRpm: undefined,
      overrideFeed: undefined,
    };

    const currentEval = evaluateOperation(
      area,
      currentTool,
      material,
      machine,
      economics,
      extra
    );
    const candidateCycles = getCandidateCycles(area, cleanTool, material);

    let bestArea: MachiningArea = { ...area };
    let bestEval = currentEval;
    let bestScore =
      currentEval.status === 'overload'
        ? currentEval.costTotalINR + 500
        : currentEval.costTotalINR;

    for (const cycle of candidateCycles) {
      const grid = getSearchGridForCycle(area, cleanTool, cycle, material);
      for (const params of grid) {
        const trialArea: MachiningArea = {
          ...area,
          cycle,
          params,
        };
        const res = evaluateOperation(
          trialArea,
          cleanTool,
          material,
          machine,
          economics,
          extra
        );

        const withinPower = res.spindlePowerPct <= economics.safetyMarginPct;
        const withinTorque = res.spindleTorquePct <= economics.safetyMarginPct;
        const withinLife = res.taylorToolLifeMin >= economics.minToolLifeMin;
        const withinRa =
          cycle !== 'contour_finish' && cycle !== 'spiral_finish'
            ? true
            : res.predictedRaUm <= area.targetRaUm;
        const withinDefl =
          cycle !== 'contour_finish' && cycle !== 'spiral_finish'
            ? true
            : res.deflectionUm <= area.toleranceMm * 1000 * 0.45;

        const isFeasible =
          withinPower &&
          withinTorque &&
          withinLife &&
          withinRa &&
          withinDefl &&
          res.status !== 'overload';
        const penalty = isFeasible
          ? 0
          : (withinPower ? 0 : 120) +
            (withinTorque ? 0 : 120) +
            (withinLife ? 0 : 45) +
            (withinRa ? 0 : 30) +
            (withinDefl ? 0 : 30);

        const score = res.costTotalINR + penalty;
        if (score < bestScore) {
          bestScore = score;
          bestArea = trialArea;
          bestEval = res;
        }
      }
    }

    const changed =
      bestArea.cycle !== area.cycle ||
      Math.abs(bestArea.params.vc - area.params.vc) >= 1 ||
      Math.abs(bestArea.params.fz - area.params.fz) >= 0.002 ||
      Math.abs(bestArea.params.ae - area.params.ae) >= 0.05 ||
      Math.abs(bestArea.params.ap - area.params.ap) >= 0.05 ||
      currentEval.status !== 'ok';

    if (changed) {
      const reasons: string[] = [];
      if (currentEval.status === 'overload' && !currentEval.clampCollision) {
        reasons.push(
          `Fixed ${material.name} thermal/spindle overload (${currentEval.effectiveVc} → ${bestEval.effectiveVc} m/min)`
        );
      }
      if (bestArea.cycle !== area.cycle) {
        reasons.push(
          `Upgraded ${area.cycle} → ${bestArea.cycle} (${bestEval.controllerCycleCode ?? controller.name})`
        );
      }
      if (bestEval.totalOpTimeSec < currentEval.totalOpTimeSec * 0.96) {
        const dt = currentEval.totalOpTimeSec - bestEval.totalOpTimeSec;
        reasons.push(`Cut op time by ${dt.toFixed(1)}s`);
      }
      if (bestEval.taylorToolLifeMin > currentEval.taylorToolLifeMin * 1.15) {
        reasons.push(
          `Extended tool life ${currentEval.taylorToolLifeMin.toFixed(0)} → ${bestEval.taylorToolLifeMin.toFixed(0)} min`
        );
      }
      if (reasons.length === 0) {
        reasons.push('Tuned Vc/fz/ae/ap for minimum combined machine + tooling cost/part');
      }

      recommendations.push({
        areaId: area.id,
        areaName: area.name,
        opSeq: area.opSeq,
        previousCycle: area.cycle,
        recommendedCycle: bestArea.cycle,
        previousToolId: area.assignedToolId,
        recommendedToolId: bestArea.assignedToolId,
        previousParams: area.params,
        recommendedParams: bestArea.params,
        previousTimeSec: currentEval.totalOpTimeSec,
        optimizedTimeSec: bestEval.totalOpTimeSec,
        previousCostINR: currentEval.costTotalINR,
        optimizedCostINR: bestEval.costTotalINR,
        previousToolLifeMin: currentEval.taylorToolLifeMin,
        optimizedToolLifeMin: bestEval.taylorToolLifeMin,
        rationale: reasons.join('; '),
      });
    }

    return bestArea;
  });

  const opOrder: Record<OperationSeq, number> = {
    OP10: 1,
    OP20: 2,
    OP30: 3,
    OP40: 4,
    OP50: 5,
    OP60: 6,
  };
  const phasePriority = (a: MachiningArea): number => {
    if (a.featureType === 'face') return 1;
    if (
      a.cycle === 'high_feed' ||
      a.cycle === 'face_mill_zig' ||
      a.cycle === 'trochoidal_hem' ||
      a.cycle === 'adaptive_clearing' ||
      a.cycle === 'plunge_roughing' ||
      a.cycle === 'circular_bore_mill' ||
      a.cycle === 'conventional_pocket'
    )
      return 2;
    if (a.cycle === 'rest_machining') return 3;
    if (a.cycle === 'peck_drill' || a.cycle === 'chipbreak_drill') return 4;
    if (a.cycle === 'ream' || a.cycle === 'helical_threadmill' || a.cycle === 'rigid_tap')
      return 5;
    if (a.cycle === 'contour_finish' || a.cycle === 'spiral_finish') return 6;
    return 7;
  };

  const reorderedAreas = [...updatedAreas].sort((a, b) => {
    if (opOrder[a.opSeq] !== opOrder[b.opSeq]) return opOrder[a.opSeq] - opOrder[b.opSeq];
    if (phasePriority(a) !== phasePriority(b)) return phasePriority(a) - phasePriority(b);
    return a.assignedToolId.localeCompare(b.assignedToolId);
  });

  const cleanTools = tools.map((t) => ({
    ...t,
    overrideRpm: undefined,
    overrideFeed: undefined,
  }));

  const optimized = evaluateSetup(
    reorderedAreas,
    cleanTools,
    material,
    machine,
    economics,
    opFilter,
    extra
  );

  const cycleTimeSavedSec = Number(
    (baseline.effectivePartCycleTimeSec - optimized.effectivePartCycleTimeSec).toFixed(1)
  );
  const cycleTimeSavedPct =
    baseline.effectivePartCycleTimeSec > 0
      ? Number(((cycleTimeSavedSec / baseline.effectivePartCycleTimeSec) * 100).toFixed(1))
      : 0;

  const costSavedPerPartINR = Number(
    (baseline.totalCostPerPartINR - optimized.totalCostPerPartINR).toFixed(2)
  );
  const costSavedPct =
    baseline.totalCostPerPartINR > 0
      ? Number(((costSavedPerPartINR / baseline.totalCostPerPartINR) * 100).toFixed(1))
      : 0;

  const annualSavingsINR = Math.round(costSavedPerPartINR * economics.annualVolume);
  const annualSavingsUSD = Math.round(annualSavingsINR / economics.inrPerUsd);

  const baseAvgLife =
    baseline.operations.length > 0
      ? baseline.operations.reduce((acc, o) => acc + o.taylorToolLifeMin, 0) /
        baseline.operations.length
      : 1;
  const optAvgLife =
    optimized.operations.length > 0
      ? optimized.operations.reduce((acc, o) => acc + o.taylorToolLifeMin, 0) /
        optimized.operations.length
      : 1;

  const avgToolLifeGainPct = Number(
    (((optAvgLife - baseAvgLife) / Math.max(1, baseAvgLife)) * 100).toFixed(1)
  );

  const insights: string[] = [
    `Active Controller: ${controller.name} (${controller.hsmSmoothingCode}) applied to dynamic toolpaths.`,
    `Upgrading roughing & drilling to Trochoidal HEM, High-Feed, and Chip-Break cycles lowers engagement & cuts non-cutting retract air-time in ${material.name}.`,
    `Tool sequence clustering reduced ATC switches by ${Math.max(0, baseline.atcCount - optimized.atcCount)} changes per cycle.`,
  ];

  if (baseline.overloadCount > 0 && optimized.overloadCount === 0) {
    insights.unshift(
      `Resolved ${baseline.overloadCount} critical speed/thermal overload(s) for ${material.name}.`
    );
  }

  return {
    baseline,
    optimized,
    optimizedAreas: reorderedAreas,
    recommendations,
    insights,
    savings: {
      cycleTimeSavedSec,
      cycleTimeSavedPct,
      costSavedPerPartINR,
      costSavedPct,
      annualSavingsINR,
      annualSavingsUSD,
      atcReduced: Math.max(0, baseline.atcCount - optimized.atcCount),
      avgToolLifeGainPct,
    },
  };
}
