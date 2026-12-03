import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * Generates a genuine topological B-Rep ISO-10303-21 AP214 .STEP solid component
 * (a stepped aerospace machined housing block with a recessed pocket cavity: 120 x 72 x 20 mm)
 * so OpenCASCADE WASM tessellates a real closed 3D CAD solid with B-Rep faces!
 */
function buildSteppedPocketBracketStep(): string {
  const lines: string[] = [];
  let id = 10;
  const next = () => id++;

  const pt = (x: number, y: number, z: number) => {
    const i = next();
    lines.push(`#${i}=CARTESIAN_POINT('',(${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}));`);
    return i;
  };
  const vtx = (x: number, y: number, z: number) => {
    const p = pt(x, y, z);
    const i = next();
    lines.push(`#${i}=VERTEX_POINT('',#${p});`);
    return { v: i, p, x, y, z };
  };
  const dir = (x: number, y: number, z: number) => {
    const i = next();
    lines.push(`#${i}=DIRECTION('',(${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}));`);
    return i;
  };
  const vec = (dx: number, dy: number, dz: number) => {
    const len = Math.hypot(dx, dy, dz) || 1;
    const d = dir(dx / len, dy / len, dz / len);
    const i = next();
    lines.push(`#${i}=VECTOR('',#${d},1.0);`);
    return i;
  };
  const edge = (
    a: { v: number; p: number; x: number; y: number; z: number },
    b: { v: number; p: number; x: number; y: number; z: number }
  ) => {
    const vc = vec(b.x - a.x, b.y - a.y, b.z - a.z);
    const ln = next();
    lines.push(`#${ln}=LINE('',#${a.p},#${vc});`);
    const ec = next();
    lines.push(`#${ec}=EDGE_CURVE('',#${a.v},#${b.v},#${ln},.T.);`);
    return ec;
  };
  const oe = (ec: number, orient: boolean) => {
    const i = next();
    lines.push(`#${i}=ORIENTED_EDGE('',*,*,#${ec},${orient ? '.T.' : '.F.'});`);
    return i;
  };
  const planeFace = (
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    outerOes: number[],
    innerOes?: number[]
  ) => {
    const orig = pt(px, py, pz);
    const nd = dir(nx, ny, nz);
    const ref = Math.abs(nz) > 0.9 ? dir(1, 0, 0) : dir(0, 0, 1);
    const ax = next();
    lines.push(`#${ax}=AXIS2_PLACEMENT_3D('',#${orig},#${nd},#${ref});`);
    const pl = next();
    lines.push(`#${pl}=PLANE('',#${ax});`);

    const elOuter = next();
    lines.push(`#${elOuter}=EDGE_LOOP('',(${outerOes.map((o) => `#${o}`).join(',')}));`);
    const fbOuter = next();
    lines.push(`#${fbOuter}=FACE_OUTER_BOUND('',#${elOuter},.T.);`);

    const bounds = [fbOuter];
    if (innerOes && innerOes.length > 0) {
      const elInner = next();
      lines.push(`#${elInner}=EDGE_LOOP('',(${innerOes.map((o) => `#${o}`).join(',')}));`);
      const fbInner = next();
      lines.push(`#${fbInner}=FACE_BOUND('',#${elInner},.T.);`);
      bounds.push(fbInner);
    }

    const af = next();
    lines.push(`#${af}=ADVANCED_FACE('',(${bounds.map((b) => `#${b}`).join(',')}),#${pl},.T.);`);
    return af;
  };

  // Outer Box: X in [-60, 60] (120mm), Y in [-36, 36] (72mm), Z in [-20, 0] (20mm)
  const b0 = vtx(-60, -36, -20);
  const b1 = vtx(60, -36, -20);
  const b2 = vtx(60, 36, -20);
  const b3 = vtx(-60, 36, -20);

  const t0 = vtx(-60, -36, 0);
  const t1 = vtx(60, -36, 0);
  const t2 = vtx(60, 36, 0);
  const t3 = vtx(-60, 36, 0);

  // Inner Pocket Mouth on Z=0: X in [-38, 38] (76mm), Y in [-20, 20] (40mm)
  const pm0 = vtx(-38, -20, 0);
  const pm1 = vtx(38, -20, 0);
  const pm2 = vtx(38, 20, 0);
  const pm3 = vtx(-38, 20, 0);

  // Inner Pocket Floor at Z=-8:
  const pf0 = vtx(-38, -20, -8);
  const pf1 = vtx(38, -20, -8);
  const pf2 = vtx(38, 20, -8);
  const pf3 = vtx(-38, 20, -8);

  // Outer edges
  const eb0 = edge(b0, b1);
  const eb1 = edge(b1, b2);
  const eb2 = edge(b2, b3);
  const eb3 = edge(b3, b0);

  const et0 = edge(t0, t1);
  const et1 = edge(t1, t2);
  const et2 = edge(t2, t3);
  const et3 = edge(t3, t0);

  const ev0 = edge(b0, t0);
  const ev1 = edge(b1, t1);
  const ev2 = edge(b2, t2);
  const ev3 = edge(b3, t3);

  // Pocket mouth, floor, and vertical wall edges
  const epm0 = edge(pm0, pm1);
  const epm1 = edge(pm1, pm2);
  const epm2 = edge(pm2, pm3);
  const epm3 = edge(pm3, pm0);

  const epf0 = edge(pf0, pf1);
  const epf1 = edge(pf1, pf2);
  const epf2 = edge(pf2, pf3);
  const epf3 = edge(pf3, pf0);

  const epv0 = edge(pf0, pm0);
  const epv1 = edge(pf1, pm1);
  const epv2 = edge(pf2, pm2);
  const epv3 = edge(pf3, pm3);

  const faces: number[] = [];
  // Bottom face (normal -Z)
  faces.push(planeFace(0, 0, -20, 0, 0, -1, [oe(eb0, false), oe(eb3, false), oe(eb2, false), oe(eb1, false)]));
  // 4 Outer Side Walls
  faces.push(planeFace(0, -36, 0, 0, -1, 0, [oe(eb0, true), oe(ev1, true), oe(et0, false), oe(ev0, false)]));
  faces.push(planeFace(60, 0, 0, 1, 0, 0, [oe(eb1, true), oe(ev2, true), oe(et1, false), oe(ev1, false)]));
  faces.push(planeFace(0, 36, 0, 0, 1, 0, [oe(eb2, true), oe(ev3, true), oe(et2, false), oe(ev2, false)]));
  faces.push(planeFace(-60, 0, 0, -1, 0, 0, [oe(eb3, true), oe(ev0, true), oe(et3, false), oe(ev3, false)]));

  // Top Face with Inner Pocket Cutout (normal +Z)
  faces.push(
    planeFace(
      0,
      0,
      0,
      0,
      0,
      1,
      [oe(et0, true), oe(et1, true), oe(et2, true), oe(et3, true)],
      [oe(epm0, false), oe(epm3, false), oe(epm2, false), oe(epm1, false)]
    )
  );

  // 4 Inner Pocket Walls (normals pointing inward into cavity)
  faces.push(planeFace(0, -20, -4, 0, 1, 0, [oe(epf0, false), oe(epv0, true), oe(epm0, true), oe(epv1, false)]));
  faces.push(planeFace(38, 0, -4, -1, 0, 0, [oe(epf1, false), oe(epv1, true), oe(epm1, true), oe(epv2, false)]));
  faces.push(planeFace(0, 20, -4, 0, -1, 0, [oe(epf2, false), oe(epv2, true), oe(epm2, true), oe(epv3, false)]));
  faces.push(planeFace(-38, 0, -4, 1, 0, 0, [oe(epf3, false), oe(epv3, true), oe(epm3, true), oe(epv0, false)]));

  // Pocket Floor at Z=-8 (normal +Z)
  faces.push(planeFace(0, 0, -8, 0, 0, 1, [oe(epf0, true), oe(epf1, true), oe(epf2, true), oe(epf3, true)]));

  const shell = next();
  lines.push(`#${shell}=CLOSED_SHELL('',(${faces.map((f) => `#${f}`).join(',')}));`);
  const brep = next();
  lines.push(`#${brep}=MANIFOLD_SOLID_BREP('MACHINED_HOUSING_120X72X20',#${shell});`);
  const origWorld = pt(0, 0, 0);
  const dzWorld = dir(0, 0, 1);
  const dxWorld = dir(1, 0, 0);
  const axWorld = next();
  lines.push(`#${axWorld}=AXIS2_PLACEMENT_3D('',#${origWorld},#${dzWorld},#${dxWorld});`);
  const abrep = next();
  lines.push(
    `#${abrep}=ADVANCED_BREP_SHAPE_REPRESENTATION('MACHINED_HOUSING_120X72X20',(#${brep},#${axWorld}),#4);`
  );

  return [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('OptiCAM 3D Sample Machined B-Rep Component'),'2;1');",
    "FILE_NAME('AEROSPACE_HOUSING_120X72X20.step','2026-12-02T15:00:00',('OptiCAM 3D'),('Universal CAM'),'OCCT','OptiCAM','');",
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));",
    'ENDSEC;',
    'DATA;',
    "#1=APPLICATION_CONTEXT('automotive_design');",
    "#2=PRODUCT('AEROSPACE_HOUSING_120X72X20','AEROSPACE_HOUSING_120X72X20','',(#3));",
    "#3=PRODUCT_CONTEXT('',#1,'mechanical');",
    '#4=(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#5))GLOBAL_UNIT_ASSIGNED_CONTEXT((#6,#7,#8))REPRESENTATION_CONTEXT(\'Context3D\',\'3D Context\'));',
    "#5=UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-05),#6,'distance_accuracy_value','');",
    '#6=(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.));',
    '#7=(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.));',
    '#8=(NAMED_UNIT(*)SOLID_ANGLE_UNIT()SI_UNIT($,.STERADIAN.));',
    ...lines,
    'ENDSEC;',
    'END-ISO-10303-21;',
    '',
  ].join('\n');
}

export async function GET() {
  const step = buildSteppedPocketBracketStep();
  return new NextResponse(step, {
    status: 200,
    headers: {
      'Content-Type': 'application/step; charset=utf-8',
      'Content-Disposition': 'attachment; filename="AEROSPACE_HOUSING_120X72X20.step"',
    },
  });
}
