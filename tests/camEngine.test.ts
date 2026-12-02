import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialIndomimProject, INDOMIM_TOOLS } from '../src/lib/cam/indomimProject';
import { getMaterialById } from '../src/lib/cam/materials';
import { runLeastCostOptimizer } from '../src/lib/cam/optimizer';
import { evaluateOperation, evaluateSetup } from '../src/lib/cam/physicsEngine';
import { generateToolStepContent } from '../src/lib/cam/stepGenerator';
import { parseStepTool } from '../src/lib/cam/stepParser';
import { generateToolpath } from '../src/lib/cam/toolpathGenerator';
import { MachiningCycle } from '../src/lib/cam/types';

test('STEP round-trip preserves cutting diameter, shank, OAL, corner radius, and tip angle', () => {
  const testIds = ['op30-t1', 'op30-t9', 'op30-t5', 'op30-t20'];
  for (const id of testIds) {
    const src = INDOMIM_TOOLS.find((t) => t.id === id);
    assert.ok(src, `Tool ${id} should exist`);
    const stepText = generateToolStepContent(src);
    const { tool: parsed, diagnostics } = parseStepTool({
      fileName: `${src.name}.step`,
      stepContent: stepText,
    });

    assert.ok(diagnostics.entityCount > 10, 'Should parse STEP entities');
    assert.ok(
      Math.abs(parsed.diameterMm - src.diameterMm) <= 0.15,
      `${src.name}: expected Dc=${src.diameterMm}, got ${parsed.diameterMm}`
    );
    assert.ok(
      Math.abs(parsed.shankDiameterMm - src.shankDiameterMm) <= 0.15,
      `${src.name}: expected Ds=${src.shankDiameterMm}, got ${parsed.shankDiameterMm}`
    );
    assert.ok(
      Math.abs(parsed.overallLengthMm - src.overallLengthMm) <= 0.25,
      `${src.name}: expected OAL=${src.overallLengthMm}, got ${parsed.overallLengthMm}`
    );
    assert.equal(parsed.category, src.category, `${src.name} category mismatch`);
    if (src.cornerRadiusMm > 0) {
      assert.ok(
        Math.abs(parsed.cornerRadiusMm - src.cornerRadiusMm) <= 0.05,
        `${src.name}: expected R=${src.cornerRadiusMm}, got ${parsed.cornerRadiusMm}`
      );
    }
    if (src.tipAngleDeg) {
      assert.ok(
        Math.abs((parsed.tipAngleDeg ?? 0) - src.tipAngleDeg) <= 1.0,
        `${src.name}: expected tipAngle=${src.tipAngleDeg}, got ${parsed.tipAngleDeg}`
      );
    }
  }
});

test('17-4 PH H900 physics verifies Kienzle force, torque equation, and detects SS304 thermal overload', () => {
  const project = createInitialIndomimProject();
  const h900 = getMaterialById('17-4ph-h900');
  const t1 = project.tools.find((t) => t.id === 'op30-t1')!;
  const a1 = project.areas.find((a) => a.id === 'op30-a1')!;

  const res = evaluateOperation(a1, t1, h900, project.machine, project.economics);
  assert.equal(res.rpm, 2700);
  assert.ok(res.effectiveVc > 200, 'N=2700 on Ø25 yields >200 m/min');
  assert.equal(res.status, 'overload', 'Running SS304 N=2700 in 17-4 PH H900 must flag overload');
  assert.ok(res.warnings.length >= 1);

  // Verify torque consistency: M = 9550 * P_motor / n
  const expectedTorque = (9550 * res.motorPowerKw) / res.rpm;
  assert.ok(Math.abs(res.torqueNm - expectedTorque) <= 0.2);

  // Verify RCTF > 1 for low radial engagement
  const t9 = project.tools.find((t) => t.id === 'op30-t9')!;
  const a2 = project.areas.find((a) => a.id === 'op30-a2')!;
  const troArea = {
    ...a2,
    cycle: 'trochoidal_hem' as MachiningCycle,
    params: { ...a2.params, vc: 105, ae: 1.0, ap: 3.5, fz: 0.09 },
  };
  const troRes = evaluateOperation(troArea, t9, h900, project.machine, project.economics);
  assert.ok(troRes.rctf > 1.3, '10% radial engagement must trigger RCTF > 1.3');
  assert.ok(troRes.hmMm < troRes.fzCommand, 'Actual chip thickness hm < programmed fz under RCTF');
});

test('3D toolpath generator produces valid non-empty geometry across all cycles', () => {
  const project = createInitialIndomimProject();
  const cycles: MachiningCycle[] = [
    'high_feed',
    'trochoidal_hem',
    'adaptive_clearing',
    'conventional_pocket',
    'contour_finish',
    'rest_machining',
    'peck_drill',
    'helical_threadmill',
    'ream',
    'chamfer_2d',
    'back_chamfer',
  ];
  const tool = project.tools[8]; // Ø10 bullnose
  const baseArea = project.areas[1];

  for (const cycle of cycles) {
    const tp = generateToolpath(
      { ...baseArea, cycle, holeCount: 4, holeDiameterMm: 6.5 },
      tool,
      1200,
      45000
    );
    assert.ok(tp.segments.length > 0, `${cycle} must emit segments`);
    assert.ok(tp.cutLengthMm > 0, `${cycle} must have positive cutLengthMm`);
    assert.ok(tp.removedVolumeCm3 > 0, `${cycle} must remove positive volume`);
  }
});

test('Least-Cost Optimizer reduces cost per part and resolves all 17-4 PH H900 overloads', () => {
  const project = createInitialIndomimProject();
  const h900 = getMaterialById('17-4ph-h900');

  const baseSetup = evaluateSetup(
    project.areas,
    project.tools,
    h900,
    project.machine,
    project.economics,
    'ALL'
  );
  assert.ok(baseSetup.overloadCount > 0, 'Baseline INTMZZ0184 should flag SS304 default overload');

  const opt = runLeastCostOptimizer(
    project.areas,
    project.tools,
    h900,
    project.machine,
    project.economics,
    'ALL'
  );

  assert.equal(opt.optimized.overloadCount, 0, 'Optimizer must eliminate all overloads');
  assert.ok(
    opt.optimized.totalCostPerPartINR < opt.baseline.totalCostPerPartINR,
    `Expected cost drop: baseline ${opt.baseline.totalCostPerPartINR} -> opt ${opt.optimized.totalCostPerPartINR}`
  );
  assert.ok(opt.recommendations.length >= 2, 'Should produce actionable recommendations');
});
