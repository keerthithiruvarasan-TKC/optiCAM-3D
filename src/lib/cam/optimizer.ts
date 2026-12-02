import { evaluateOperation, evaluateSetup } from './physicsEngine';
import {
  CuttingParams,
  EconomicsConfig,
  MachineSpec,
  MachiningArea,
  MachiningCycle,
  MaterialSpec,
  OptimizationRecommendation,
  OptimizationResult,
  OperationSeq,
  ToolDefinition,
} from './types';

function getCandidateCycles(area: MachiningArea, tool: ToolDefinition): MachiningCycle[] {
  switch (area.featureType) {
    case 'face':
      return tool.category === 'high_feed'
        ? ['high_feed']
        : ['high_feed', 'adaptive_clearing'];
    case 'pocket':
    case 'slot':
      return tool.category === 'high_feed'
        ? ['high_feed', 'adaptive_clearing']
        : ['trochoidal_hem', 'adaptive_clearing'];
    case 'contour':
      if (area.cycle === 'rest_machining') return ['rest_machining'];
      if (area.cycle === 'adaptive_clearing' || area.cycle === 'trochoidal_hem') {
        return ['trochoidal_hem', 'adaptive_clearing', 'contour_finish'];
      }
      return ['contour_finish', 'spiral_finish'];
    case 'hole':
      return area.cycle === 'ream' ? ['ream'] : ['peck_drill'];
    case 'thread':
      return ['helical_threadmill'];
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
        // New-age HEM: deep axial (up to 1.5xD or full depth), light radial (8%–14% D) + RCTF boost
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

      if (cycle === 'high_feed') {
        ae = Number((dc * 0.68).toFixed(2));
        ap = Number(Math.min(depth, tool.category === 'high_feed' ? 0.55 : 0.4).toFixed(2));
        fz = Number((recHm * fm * 1.5).toFixed(4)); // shallow lead-angle chip thinning boost
      } else if (cycle === 'adaptive_clearing') {
        ae = Number((dc * 0.18).toFixed(2));
        ap = Number(Math.min(depth, Math.max(1.0, dc * 0.9)).toFixed(2));
        fz = Number((recHm * fm * 1.35).toFixed(4));
      } else if (cycle === 'contour_finish' || cycle === 'spiral_finish') {
        ae = Number(Math.min(0.35, dc * 0.08).toFixed(2));
        ap = Number(Math.min(depth, Math.max(0.8, dc * 0.85)).toFixed(2));
        fz = Number((recHm * fm).toFixed(4));
      } else if (cycle === 'peck_drill' || cycle === 'ream') {
        ae = dc;
        ap = depth;
        fz = Number((recHm * fm).toFixed(4));
      } else if (cycle === 'helical_threadmill') {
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

/**
 * Runs constrained least-cost optimization across all enabled machining areas:
 * 1. Upgrades conventional cycles to new-age cycles (Trochoidal HEM / High-Feed / Adaptive)
 * 2. Searches (Vc, fz, ae, ap) minimizing Total Cost per Part subject to spindle load, deflection, Ra, and Taylor tool life constraints
 * 3. Reorders operations within each OP setup to minimize ATC tool changes
 */
export function runLeastCostOptimizer(
  areas: MachiningArea[],
  tools: ToolDefinition[],
  material: MaterialSpec,
  machine: MachineSpec,
  economics: EconomicsConfig,
  opFilter: OperationSeq | 'ALL' = 'ALL'
): OptimizationResult {
  const baseline = evaluateSetup(areas, tools, material, machine, economics, opFilter);
  const toolMap = new Map(tools.map((t) => [t.id, t]));
  const recommendations: OptimizationRecommendation[] = [];

  const updatedAreas: MachiningArea[] = areas.map((area) => {
    if (!area.enabled || (opFilter !== 'ALL' && area.opSeq !== opFilter)) {
      return { ...area };
    }

    const currentTool = toolMap.get(area.assignedToolId) ?? tools[0];
    if (!currentTool) return { ...area };

    // Remove raw override flags when optimizing parameters
    const cleanTool: ToolDefinition = {
      ...currentTool,
      overrideRpm: undefined,
      overrideFeed: undefined,
    };

    const currentEval = evaluateOperation(area, currentTool, material, machine, economics);
    const candidateCycles = getCandidateCycles(area, cleanTool);

    let bestArea: MachiningArea = { ...area };
    let bestEval = currentEval;
    let bestScore = currentEval.status === 'overload' ? currentEval.costTotalINR + 500 : currentEval.costTotalINR;

    for (const cycle of candidateCycles) {
      const grid = getSearchGridForCycle(area, cleanTool, cycle, material);
      for (const params of grid) {
        const trialArea: MachiningArea = {
          ...area,
          cycle,
          params,
        };
        const res = evaluateOperation(trialArea, cleanTool, material, machine, economics);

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

        const isFeasible = withinPower && withinTorque && withinLife && withinRa && withinDefl && res.status !== 'overload';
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
      if (currentEval.status === 'overload') {
        reasons.push(
          `Fixed ${material.name} thermal/spindle overload (${currentEval.effectiveVc} → ${bestEval.effectiveVc} m/min)`
        );
      }
      if (bestArea.cycle !== area.cycle) {
        reasons.push(`Upgraded cycle ${area.cycle} → ${bestArea.cycle} for constant engagement & chip thinning`);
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

  // Group tools cleanly within each OP (roughing first, then drills/threads, then finish/chamfer, clustering identical tools)
  const opOrder: Record<OperationSeq, number> = { OP30: 1, OP40: 2, OP50: 3 };
  const phasePriority = (a: MachiningArea): number => {
    if (a.featureType === 'face') return 1;
    if (a.cycle === 'high_feed' || a.cycle === 'trochoidal_hem' || a.cycle === 'adaptive_clearing' || a.cycle === 'conventional_pocket') return 2;
    if (a.cycle === 'rest_machining') return 3;
    if (a.cycle === 'peck_drill') return 4;
    if (a.cycle === 'ream' || a.cycle === 'helical_threadmill') return 5;
    if (a.cycle === 'contour_finish' || a.cycle === 'spiral_finish') return 6;
    return 7;
  };

  const reorderedAreas = [...updatedAreas].sort((a, b) => {
    if (opOrder[a.opSeq] !== opOrder[b.opSeq]) return opOrder[a.opSeq] - opOrder[b.opSeq];
    if (phasePriority(a) !== phasePriority(b)) return phasePriority(a) - phasePriority(b);
    return a.assignedToolId.localeCompare(b.assignedToolId);
  });

  // Strip override flags from tools when evaluating optimized setup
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
    opFilter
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
    `Switching roughing pockets to Trochoidal HEM & High-Feed reduces radial arc-of-contact below 50° — preventing work-hardening and edge chipping in ${material.name}.`,
    `SW 4-Axis Twin-Spindle parallel cutting divides effective cycle time per part by ${machine.spindleCount}× (${optimized.effectivePartCycleTimeSec.toFixed(1)}s/part, ${optimized.partsPerHour.toFixed(1)} parts/hr).`,
    `Tool sequence clustering reduced ATC switches by ${Math.max(0, baseline.atcCount - optimized.atcCount)} changes per cycle.`,
  ];

  if (baseline.overloadCount > 0 && optimized.overloadCount === 0) {
    insights.unshift(
      `Resolved ${baseline.overloadCount} critical speed/thermal overload(s) from the original SS 304 tool-sheet defaults for ${material.name}.`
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
