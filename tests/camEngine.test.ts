import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDxf2DTool, parseStlMesh } from '../src/lib/cam/cadParsers';
import { CONTROLLERS, generateControllerNcProgram } from '../src/lib/cam/controllers';
import { estimateMachineHourlyRate, estimateToolCostAndEdges } from '../src/lib/cam/costEstimator';
import { createInitialIndomimProject, INDOMIM_TOOLS } from '../src/lib/cam/indomimProject';
import { getMaterialById } from '../src/lib/cam/materials';
import { runLeastCostOptimizer } from '../src/lib/cam/optimizer';
import { evaluateOperation, evaluateSetup } from '../src/lib/cam/physicsEngine';
import { generateToolStepContent } from '../src/lib/cam/stepGenerator';
import { parseStepTool } from '../src/lib/cam/stepParser';
import { generateToolpath } from '../src/lib/cam/toolpathGenerator';
import { ClampingZone, MachiningCycle } from '../src/lib/cam/types';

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

  const expectedTorque = (9550 * res.motorPowerKw) / res.rpm;
  assert.ok(Math.abs(res.torqueNm - expectedTorque) <= 0.2);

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

test('3D toolpath generator produces valid non-empty geometry across all 17 cycles', () => {
  const project = createInitialIndomimProject();
  const cycles: MachiningCycle[] = [
    'high_feed',
    'face_mill_zig',
    'trochoidal_hem',
    'adaptive_clearing',
    'plunge_roughing',
    'circular_bore_mill',
    'conventional_pocket',
    'contour_finish',
    'spiral_finish',
    'rest_machining',
    'chipbreak_drill',
    'peck_drill',
    'rigid_tap',
    'helical_threadmill',
    'ream',
    'chamfer_2d',
    'back_chamfer',
  ];
  const tool = project.tools[8];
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

test('Near-Net MIM stock reduces removal volume and Clamping keep-out collision is detected', () => {
  const project = createInitialIndomimProject();
  const h900 = getMaterialById('17-4ph-h900');
  const faceArea = project.areas[0];
  const tool = project.tools[8];

  const blockOp = evaluateOperation(
    { ...faceArea, params: { ...faceArea.params, vc: 95 } },
    tool,
    h900,
    project.machine,
    project.economics,
    { stock: { form: 'rectangular_block', lengthX: 157, widthY: 80, thicknessZ: 15 } }
  );
  const mimOp = evaluateOperation(
    { ...faceArea, params: { ...faceArea.params, vc: 95 } },
    tool,
    h900,
    project.machine,
    project.economics,
    {
      stock: {
        form: 'near_net_mim_casting',
        skinAllowanceMm: 0.5,
        lengthX: 157,
        widthY: 80,
        thicknessZ: 15,
      },
    }
  );
  assert.ok(
    mimOp.removedVolumeCm3 < blockOp.removedVolumeCm3,
    'Near-Net MIM skin allowance should remove less bulk volume than full face depth'
  );

  // Place a top toe-clamp right in the middle of the face area -> must trigger clampCollision!
  const collidingClamp: ClampingZone = {
    id: 'bad-clamp',
    name: 'Center Toe Clamp',
    opSeq: 'OP30',
    clampType: 'toe_clamp',
    x: 0,
    y: 0,
    zTop: 5,
    zBottom: -3,
    width: 20,
    length: 20,
    clampingForceKn: 20,
    rigidity: 'high',
    keepOutMarginMm: 2,
    enabled: true,
  };
  const colOp = evaluateOperation(
    { ...faceArea, params: { ...faceArea.params, vc: 95 } },
    tool,
    h900,
    project.machine,
    project.economics,
    { clampingZones: [collidingClamp] }
  );
  assert.equal(colOp.clampCollision, true, 'Must detect toolpath-clamp collision');
  assert.equal(colOp.status, 'overload');
});

test('All 6 CNC Controller Post-Processors emit valid controller-native syntax', () => {
  const project = createInitialIndomimProject();
  const h900 = getMaterialById('17-4ph-h900');
  const summary = evaluateSetup(
    project.areas.slice(0, 4),
    project.tools,
    h900,
    project.machine,
    project.economics,
    'OP30'
  );

  for (const ctrl of CONTROLLERS) {
    const code = generateControllerNcProgram({
      controllerId: ctrl.id,
      partNumber: 'INTMZZ0184',
      material: h900,
      machine: project.machine,
      stock: project.stock,
      clampingZones: project.clampingZones,
      summary,
      tools: project.tools,
    });
    assert.ok(code.length > 150, `${ctrl.name} NC program should be non-trivial`);
    if (ctrl.id === 'siemens_840d') assert.ok(code.includes('CYCLE832'));
    if (ctrl.id === 'heidenhain_tnc640') assert.ok(code.includes('BLK FORM'));
    if (ctrl.id === 'fanuc_31i') assert.ok(code.includes('G05.1'));
  }
});

test('Auto-Assumed Machine Hour Rate, Tool Cost Estimator, ASCII STL, and 2D DXF parsers work', () => {
  const project = createInitialIndomimProject();
  const rate = estimateMachineHourlyRate(project.machine);
  assert.ok(rate.totalHourlyRateINR > 1000 && rate.totalHourlyRateINR < 10000);

  const toolEst = estimateToolCostAndEdges(project.tools[0]);
  assert.ok(toolEst.toolCostINR >= 1000);
  assert.ok(toolEst.edgesPerTool >= 4);

  const asciiStl = `solid box
  facet normal 0 0 1
    outer loop
      vertex 0 0 0
      vertex 40 0 0
      vertex 40 25 12
    endloop
  endfacet
endsolid box`;
  const stlMesh = parseStlMesh(new TextEncoder().encode(asciiStl).buffer);
  assert.equal(stlMesh.triangleCount, 1);
  assert.equal(stlMesh.partBounds.lengthX, 40);

  const dxfSample = [
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'LINE', '10', '0', '20', '-6', '11', '65', '21', '6',
    '0', 'ENDSEC', '0', 'EOF',
  ].join('\n');
  const dxf = parseDxf2DTool(dxfSample);
  assert.equal(dxf.polylines.length, 1);
  assert.equal(dxf.estimatedDiameterMm, 12);
  assert.equal(dxf.estimatedOalMm, 65);
});
