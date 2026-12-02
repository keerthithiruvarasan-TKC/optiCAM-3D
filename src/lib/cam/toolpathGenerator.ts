import {
  MachiningArea,
  StockDimensions,
  ToolDefinition,
  ToolpathSegment,
} from './types';

export interface GeneratedToolpathStats {
  segments: ToolpathSegment[];
  cutLengthMm: number;
  rampLengthMm: number;
  linkLengthMm: number;
  rapidLengthMm: number;
  removedVolumeCm3: number;
  effectiveEngagementDeg: number;
  passCount: number;
}

function dist3(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

function polylineLength(pts: [number, number, number][]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += dist3(pts[i - 1], pts[i]);
  }
  return len;
}

function getHolePositions(area: MachiningArea): [number, number][] {
  const count = Math.max(1, area.holeCount ?? 1);
  const pts: [number, number][] = [];
  if (count === 1) return [[area.x, area.y]];
  if (count === 2) {
    const dx = Math.max(8, area.width * 0.45);
    return [
      [area.x - dx, area.y],
      [area.x + dx, area.y],
    ];
  }
  if (count === 3) {
    const rx = Math.max(6, area.width / 2);
    const ry = Math.max(6, area.length / 2);
    for (let i = 0; i < 3; i++) {
      const ang = (i * 2 * Math.PI) / 3 - Math.PI / 6;
      pts.push([area.x + rx * Math.cos(ang), area.y + ry * Math.sin(ang)]);
    }
    return pts;
  }
  if (count === 4) {
    const hx = Math.max(5, area.width / 2);
    const hy = Math.max(5, area.length / 2);
    return [
      [area.x - hx, area.y - hy],
      [area.x + hx, area.y - hy],
      [area.x + hx, area.y + hy],
      [area.x - hx, area.y + hy],
    ];
  }
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const px =
      cols > 1 ? area.x - area.width / 2 + (c / (cols - 1)) * area.width : area.x;
    const py =
      rows > 1 ? area.y - area.length / 2 + (r / (rows - 1)) * area.length : area.y;
    pts.push([px, py]);
  }
  return pts;
}

function buildPerimeterPoints(
  area: MachiningArea,
  z: number,
  radialOffset = 0,
  stepsPerCorner = 6
): [number, number, number][] {
  const halfW = Math.max(1.5, area.width / 2 + radialOffset);
  const halfL = Math.max(1.5, area.length / 2 + radialOffset);

  if (area.shape === 'circle') {
    const r = Math.max(1, area.width / 2 + radialOffset);
    const pts: [number, number, number][] = [];
    const segs = 28;
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      pts.push([area.x + r * Math.cos(th), area.y + r * Math.sin(th), z]);
    }
    return pts;
  }

  if (area.shape === 'contour_oval' || area.shape === 'stadium') {
    const r = Math.min(
      halfW,
      halfL,
      Math.max(2, (area.cornerRadiusMm || Math.min(halfW, halfL) * 0.85) + radialOffset)
    );
    const straightX = Math.max(0, halfW - r);
    const straightY = Math.max(0, halfL - r);
    const pts: [number, number, number][] = [];
    const corners: { cx: number; cy: number; a0: number; a1: number }[] = [
      { cx: area.x + straightX, cy: area.y + straightY, a0: 0, a1: Math.PI / 2 },
      { cx: area.x - straightX, cy: area.y + straightY, a0: Math.PI / 2, a1: Math.PI },
      { cx: area.x - straightX, cy: area.y - straightY, a0: Math.PI, a1: 1.5 * Math.PI },
      { cx: area.x + straightX, cy: area.y - straightY, a0: 1.5 * Math.PI, a1: 2 * Math.PI },
    ];
    for (const c of corners) {
      for (let s = 0; s <= stepsPerCorner; s++) {
        const a = c.a0 + (s / stepsPerCorner) * (c.a1 - c.a0);
        pts.push([c.cx + r * Math.cos(a), c.cy + r * Math.sin(a), z]);
      }
    }
    pts.push(pts[0]);
    return pts;
  }

  const r = Math.min(halfW - 0.1, halfL - 0.1, Math.max(0.5, area.cornerRadiusMm));
  const corners = [
    { cx: area.x + halfW - r, cy: area.y + halfL - r, a0: 0, a1: Math.PI / 2 },
    { cx: area.x - halfW + r, cy: area.y + halfL - r, a0: Math.PI / 2, a1: Math.PI },
    { cx: area.x - halfW + r, cy: area.y - halfL + r, a0: Math.PI, a1: 1.5 * Math.PI },
    { cx: area.x + halfW - r, cy: area.y - halfL + r, a0: 1.5 * Math.PI, a1: 2 * Math.PI },
  ];
  const pts: [number, number, number][] = [];
  for (const c of corners) {
    for (let s = 0; s <= stepsPerCorner; s++) {
      const a = c.a0 + (s / stepsPerCorner) * (c.a1 - c.a0);
      pts.push([c.cx + r * Math.cos(a), c.cy + r * Math.sin(a), z]);
    }
  }
  pts.push(pts[0]);
  return pts;
}

/**
 * Generates real 3D toolpath segments and accurate geometric path lengths
 * for all 17 traditional, controller-native, and new-age milling cycles.
 */
export function generateToolpath(
  area: MachiningArea,
  tool: ToolDefinition,
  feedMmMin: number,
  rapidFeedMmMin: number,
  stock?: StockDimensions
): GeneratedToolpathStats {
  const segments: ToolpathSegment[] = [];
  let totalDepth = Math.max(0.15, area.zTop - area.zBottom);

  // Near-net MIM / Casting blank skin allowance reduces bulk facing/pocket depth to skin stock if thinner
  if (
    stock?.form === 'near_net_mim_casting' &&
    stock.skinAllowanceMm &&
    (area.featureType === 'face' || area.featureType === 'contour')
  ) {
    totalDepth = Math.min(totalDepth, Math.max(0.25, stock.skinAllowanceMm));
  }

  const ap = Math.max(0.1, Math.min(totalDepth, area.params.ap || 1.0));
  const ae = Math.max(0.15, Math.min(tool.diameterMm, area.params.ae || tool.diameterMm * 0.25));
  const zSafe = Math.max(5, area.zTop + 5);
  const dc = Math.max(0.5, tool.diameterMm);
  const rampFeed = Math.max(60, feedMmMin * 0.55);
  const linkFeed = Math.min(rapidFeedMmMin * 0.45, Math.max(feedMmMin * 2.2, 3500));

  const axialLevels: number[] = [];
  const zPasses = Math.max(1, Math.ceil(totalDepth / ap));
  for (let i = 1; i <= zPasses; i++) {
    axialLevels.push(Number(Math.max(area.zBottom, area.zTop - i * (totalDepth / zPasses)).toFixed(3)));
  }

  let effectiveEngagementDeg =
    2 * Math.acos(Math.max(-1, Math.min(1, 1 - (2 * ae) / dc))) * (180 / Math.PI);
  if (!Number.isFinite(effectiveEngagementDeg) || effectiveEngagementDeg <= 0) {
    effectiveEngagementDeg = 35;
  }

  let removedVolumeMm3 = 0;

  // 1. HOLE-MAKING CYCLES (PECK DRILL / CHIPBREAK DRILL / REAM / RIGID TAP / THREADMILL)
  if (
    area.cycle === 'peck_drill' ||
    area.cycle === 'chipbreak_drill' ||
    area.cycle === 'ream' ||
    area.cycle === 'rigid_tap' ||
    area.cycle === 'helical_threadmill'
  ) {
    const holes = getHolePositions(area);
    const holeDia = area.holeDiameterMm ?? dc;
    removedVolumeMm3 =
      holes.length * Math.PI * Math.pow(holeDia / 2, 2) * totalDepth;
    if (area.cycle === 'ream') {
      removedVolumeMm3 =
        holes.length *
        Math.PI *
        (Math.pow(holeDia / 2, 2) - Math.pow(Math.max(0.2, holeDia / 2 - 0.15), 2)) *
        totalDepth;
    } else if (area.cycle === 'helical_threadmill' || area.cycle === 'rigid_tap') {
      removedVolumeMm3 *= 0.28;
    }

    let prevPos: [number, number, number] = [0, 0, zSafe + 15];

    for (const [hx, hy] of holes) {
      const entryTop: [number, number, number] = [hx, hy, area.zTop + 1.5];
      segments.push({
        type: 'rapid',
        points: [prevPos, [hx, hy, zSafe], entryTop],
        feedMmMin: rapidFeedMmMin,
      });

      if (area.cycle === 'helical_threadmill') {
        const pitch = Math.max(0.45, area.threadPitchMm ?? 0.907);
        const orbitR = Math.max(0.25, (holeDia - dc) / 2);
        const turns = Math.max(2, Math.round(totalDepth / pitch));
        const helixPts: [number, number, number][] = [];
        const ptsPerTurn = 12;
        const totalSteps = turns * ptsPerTurn;
        segments.push({
          type: 'ramp',
          points: [entryTop, [hx, hy, area.zBottom]],
          feedMmMin: feedMmMin * 1.4,
        });
        for (let s = 0; s <= totalSteps; s++) {
          const th = (s / ptsPerTurn) * Math.PI * 2;
          const z = area.zBottom + (s / totalSteps) * totalDepth;
          helixPts.push([
            Number((hx + orbitR * Math.cos(th)).toFixed(3)),
            Number((hy + orbitR * Math.sin(th)).toFixed(3)),
            Number(z.toFixed(3)),
          ]);
        }
        segments.push({
          type: 'cut',
          points: helixPts,
          feedMmMin,
          engagementAngleDeg: 48,
        });
        segments.push({
          type: 'rapid',
          points: [helixPts[helixPts.length - 1], [hx, hy, zSafe]],
          feedMmMin: rapidFeedMmMin,
        });
        prevPos = [hx, hy, zSafe];
        effectiveEngagementDeg = 48;
      } else if (area.cycle === 'peck_drill' || area.cycle === 'chipbreak_drill') {
        const peckDepth =
          area.cycle === 'chipbreak_drill'
            ? Math.max(1.8, dc * 1.6)
            : Math.max(1.2, dc * 1.1);
        const pecks = Math.max(1, Math.ceil(totalDepth / peckDepth));
        let curZ = area.zTop;
        for (let p = 1; p <= pecks; p++) {
          const nextZ = Math.max(area.zBottom, area.zTop - p * (totalDepth / pecks));
          segments.push({
            type: 'cut',
            points: [
              [hx, hy, curZ + 0.4],
              [hx, hy, nextZ],
            ],
            feedMmMin,
            engagementAngleDeg: 180,
          });
          if (p < pecks) {
            // Chip-break (G73) retracts only 0.5mm vs full retract (G83) to zTop+1.0!
            const retractZ =
              area.cycle === 'chipbreak_drill' ? nextZ + 0.5 : area.zTop + 1.0;
            segments.push({
              type: 'link',
              points: [
                [hx, hy, nextZ],
                [hx, hy, retractZ],
                [hx, hy, nextZ + 0.3],
              ],
              feedMmMin: rapidFeedMmMin * 0.75,
            });
          }
          curZ = nextZ;
        }
        segments.push({
          type: 'rapid',
          points: [
            [hx, hy, area.zBottom],
            [hx, hy, zSafe],
          ],
          feedMmMin: rapidFeedMmMin,
        });
        prevPos = [hx, hy, zSafe];
        effectiveEngagementDeg = 180;
      } else {
        // Reaming or Rigid Tapping (synchronized feed in & feed out)
        segments.push({
          type: 'cut',
          points: [
            [hx, hy, area.zTop + 0.5],
            [hx, hy, area.zBottom],
          ],
          feedMmMin,
          engagementAngleDeg: 180,
        });
        segments.push({
          type: 'cut',
          points: [
            [hx, hy, area.zBottom],
            [hx, hy, area.zTop + 0.5],
          ],
          feedMmMin: area.cycle === 'rigid_tap' ? feedMmMin : feedMmMin * 1.4,
          engagementAngleDeg: 30,
        });
        segments.push({
          type: 'rapid',
          points: [
            [hx, hy, area.zTop + 0.5],
            [hx, hy, zSafe],
          ],
          feedMmMin: rapidFeedMmMin,
        });
        prevPos = [hx, hy, zSafe];
        effectiveEngagementDeg = 60;
      }
    }
  }
  // 2. Z-AXIS PLUNGE ROUGHING (AXIAL STIFFNESS CYCLE FOR DEEP CAVITIES / WEAK CLAMPS)
  else if (area.cycle === 'plunge_roughing') {
    const islandFactor = 1 - Math.min(0.8, Math.max(0, area.islandAreaRatio ?? 0));
    removedVolumeMm3 = area.width * area.length * totalDepth * islandFactor;

    const stepX = Math.max(0.8, ae);
    const stepY = Math.max(0.8, dc * 0.55);
    const nx = Math.max(2, Math.min(18, Math.ceil((area.width - dc * 0.6) / stepX)));
    const ny = Math.max(1, Math.min(10, Math.ceil((area.length - dc * 0.6) / stepY)));
    let prev: [number, number, number] = [area.x, area.y, zSafe + 10];

    for (let iy = 0; iy < ny; iy++) {
      const py =
        ny > 1
          ? area.y - (area.length - dc) / 2 + (iy / (ny - 1)) * Math.max(0, area.length - dc)
          : area.y;
      for (let ix = 0; ix < nx; ix++) {
        const px =
          nx > 1
            ? area.x - (area.width - dc) / 2 + (ix / (nx - 1)) * Math.max(0, area.width - dc)
            : area.x;
        segments.push({
          type: 'link',
          points: [prev, [px, py, area.zTop + 1.0]],
          feedMmMin: linkFeed,
        });
        segments.push({
          type: 'cut',
          points: [
            [px, py, area.zTop + 1.0],
            [px, py, area.zBottom],
          ],
          feedMmMin,
          engagementAngleDeg: 75,
        });
        prev = [px, py, area.zTop + 1.5];
        segments.push({
          type: 'rapid',
          points: [[px, py, area.zBottom], prev],
          feedMmMin: rapidFeedMmMin,
        });
      }
    }
    effectiveEngagementDeg = 75;
  }
  // 3. CIRCULAR / HELICAL BORE MILLING (G13 / POCKET4 / CYCL DEF 252)
  else if (area.cycle === 'circular_bore_mill') {
    const boreR = Math.max(dc * 0.6, area.width / 2);
    const innerHoleR = stock?.form === 'hollow_tube' ? (stock.innerDiameterMm ?? 0) / 2 : 0;
    removedVolumeMm3 =
      Math.PI * (Math.pow(boreR, 2) - Math.pow(Math.min(boreR * 0.8, innerHoleR), 2)) * totalDepth;

    const orbitR = Math.max(0.5, boreR - dc / 2);
    const turns = Math.max(2, Math.ceil(totalDepth / Math.max(0.4, ap)));
    const totalPts = turns * 18;
    const helix: [number, number, number][] = [];
    for (let s = 0; s <= totalPts; s++) {
      const th = (s / 18) * Math.PI * 2;
      const z = area.zTop - (s / totalPts) * totalDepth;
      helix.push([
        Number((area.x + orbitR * Math.cos(th)).toFixed(3)),
        Number((area.y + orbitR * Math.sin(th)).toFixed(3)),
        Number(z.toFixed(3)),
      ]);
    }
    segments.push({
      type: 'rapid',
      points: [
        [area.x, area.y, zSafe + 10],
        [helix[0][0], helix[0][1], area.zTop + 1.5],
      ],
      feedMmMin: rapidFeedMmMin,
    });
    segments.push({
      type: 'ramp',
      points: [[helix[0][0], helix[0][1], area.zTop + 1.5], helix[0]],
      feedMmMin: rampFeed,
    });
    segments.push({
      type: 'cut',
      points: helix,
      feedMmMin,
      engagementAngleDeg: Math.min(95, effectiveEngagementDeg),
    });
    // Bottom flat cleanup circle
    const floorLoop = buildPerimeterPoints(
      { ...area, shape: 'circle', width: boreR * 2, length: boreR * 2 },
      area.zBottom,
      -dc / 2
    );
    segments.push({
      type: 'cut',
      points: floorLoop,
      feedMmMin,
      engagementAngleDeg: 45,
    });
    segments.push({
      type: 'rapid',
      points: [floorLoop[floorLoop.length - 1], [area.x, area.y, zSafe]],
      feedMmMin: rapidFeedMmMin,
    });
  }
  // 4. CONTOUR / FINISH / REST / CHAMFER CYCLES
  else if (
    area.cycle === 'contour_finish' ||
    area.cycle === 'spiral_finish' ||
    area.cycle === 'chamfer_2d' ||
    area.cycle === 'back_chamfer' ||
    area.cycle === 'rest_machining'
  ) {
    const radialAllowance =
      area.cycle === 'chamfer_2d' || area.cycle === 'back_chamfer'
        ? Math.max(0.3, totalDepth)
        : area.cycle === 'rest_machining'
          ? Math.max(1.5, ((area.params.previousToolDiaMm ?? dc * 2) - dc) * 0.4)
          : Math.max(0.25, ae);

    const perimApprox = area.perimeterMm ?? 2 * (area.width + area.length);
    removedVolumeMm3 = perimApprox * radialAllowance * totalDepth;
    if (area.cycle === 'rest_machining') {
      removedVolumeMm3 *= 0.35;
    }

    const offset =
      area.featureType === 'contour'
        ? dc / 2
        : area.cycle === 'chamfer_2d' || area.cycle === 'back_chamfer'
          ? 0
          : -dc / 2;

    let lastPos: [number, number, number] = [area.x, area.y, zSafe + 15];

    if (area.cycle === 'rest_machining') {
      const hx = Math.max(2, area.width / 2 - dc * 0.55);
      const hy = Math.max(2, area.length / 2 - dc * 0.55);
      const corners: [number, number][] = [
        [area.x - hx, area.y - hy],
        [area.x + hx, area.y - hy],
        [area.x + hx, area.y + hy],
        [area.x - hx, area.y + hy],
      ];
      for (const z of axialLevels) {
        for (const [cx, cy] of corners) {
          const arcPts: [number, number, number][] = [];
          const arcR = Math.max(0.8, dc * 0.45);
          for (let i = 0; i <= 10; i++) {
            const th = (i / 10) * Math.PI;
            arcPts.push([
              Number((cx + arcR * Math.cos(th)).toFixed(3)),
              Number((cy + arcR * Math.sin(th)).toFixed(3)),
              z,
            ]);
          }
          segments.push({
            type: 'rapid',
            points: [lastPos, [arcPts[0][0], arcPts[0][1], zSafe]],
            feedMmMin: rapidFeedMmMin,
          });
          segments.push({
            type: 'ramp',
            points: [[arcPts[0][0], arcPts[0][1], zSafe], arcPts[0]],
            feedMmMin: rampFeed,
          });
          segments.push({
            type: 'cut',
            points: arcPts,
            feedMmMin,
            engagementAngleDeg: Math.min(90, effectiveEngagementDeg),
          });
          lastPos = [arcPts[arcPts.length - 1][0], arcPts[arcPts.length - 1][1], zSafe];
        }
      }
      segments.push({
        type: 'rapid',
        points: [lastPos, [area.x, area.y, zSafe]],
        feedMmMin: rapidFeedMmMin,
      });
    } else {
      for (let li = 0; li < axialLevels.length; li++) {
        const z = axialLevels[li];
        const loop = buildPerimeterPoints(area, z, offset, 5);
        const startPt = loop[0];
        const leadInPt: [number, number, number] = [
          startPt[0] + (area.featureType === 'contour' ? 2.0 : -1.5),
          startPt[1],
          z,
        ];
        if (li === 0) {
          segments.push({
            type: 'rapid',
            points: [lastPos, [leadInPt[0], leadInPt[1], zSafe]],
            feedMmMin: rapidFeedMmMin,
          });
          segments.push({
            type: 'ramp',
            points: [[leadInPt[0], leadInPt[1], area.zTop + 1.5], leadInPt, startPt],
            feedMmMin: rampFeed,
          });
        } else {
          segments.push({
            type: 'ramp',
            points: [lastPos, startPt],
            feedMmMin: rampFeed,
          });
        }
        segments.push({
          type: 'cut',
          points: loop,
          feedMmMin,
          engagementAngleDeg: effectiveEngagementDeg,
        });
        lastPos = loop[loop.length - 1];
      }
      segments.push({
        type: 'rapid',
        points: [lastPos, [lastPos[0], lastPos[1], zSafe]],
        feedMmMin: rapidFeedMmMin,
      });
    }
  }
  // 5. TROCHOIDAL HEM (NEW-AGE CONSTANT ENGAGEMENT)
  else if (area.cycle === 'trochoidal_hem') {
    const islandFactor = 1 - Math.min(0.8, Math.max(0, area.islandAreaRatio ?? 0));
    removedVolumeMm3 = area.width * area.length * totalDepth * islandFactor;

    const cutWidth = Math.max(1.5, area.width - dc);
    const cutLen = Math.max(2, area.length - dc);
    const stepX = Math.max(0.25, ae);
    const numTrochoids = Math.max(4, Math.min(65, Math.ceil(cutWidth / stepX)));
    const loopRadiusY = Math.max(0.6, cutLen / 2);
    const loopRadiusX = Math.max(0.4, Math.min(dc * 0.45, stepX * 1.4));

    let curPos: [number, number, number] = [0, 0, zSafe + 15];

    for (let li = 0; li < axialLevels.length; li++) {
      const z = axialLevels[li];
      const zPrev = li === 0 ? area.zTop + 1.0 : axialLevels[li - 1];
      const startX = area.x - cutWidth / 2;
      const startY = area.y;

      const helixR = Math.max(0.5, Math.min(dc * 0.35, loopRadiusY * 0.5));
      const rampPts: [number, number, number][] = [];
      for (let h = 0; h <= 16; h++) {
        const th = (h / 16) * Math.PI * 4;
        const hz = zPrev - (h / 16) * (zPrev - z);
        rampPts.push([
          Number((startX + helixR * Math.cos(th)).toFixed(3)),
          Number((startY + helixR * Math.sin(th)).toFixed(3)),
          Number(hz.toFixed(3)),
        ]);
      }

      segments.push({
        type: 'rapid',
        points: [curPos, [rampPts[0][0], rampPts[0][1], zSafe]],
        feedMmMin: rapidFeedMmMin,
      });
      segments.push({
        type: 'ramp',
        points: rampPts,
        feedMmMin: rampFeed,
      });

      for (let t = 0; t <= numTrochoids; t++) {
        const cx = startX + (t / numTrochoids) * cutWidth;
        const cutPts: [number, number, number][] = [];
        const arcSamples = 10;
        for (let s = 0; s <= arcSamples; s++) {
          const th = -Math.PI / 2 + (s / arcSamples) * Math.PI;
          cutPts.push([
            Number((cx + loopRadiusX * Math.cos(th)).toFixed(3)),
            Number((area.y + loopRadiusY * Math.sin(th)).toFixed(3)),
            z,
          ]);
        }
        segments.push({
          type: 'cut',
          points: cutPts,
          feedMmMin,
          engagementAngleDeg: Math.min(55, effectiveEngagementDeg),
        });

        if (t < numTrochoids) {
          const nextCx = startX + ((t + 1) / numTrochoids) * cutWidth;
          const topPt = cutPts[cutPts.length - 1];
          const botNext: [number, number, number] = [
            Number(nextCx.toFixed(3)),
            Number((area.y - loopRadiusY).toFixed(3)),
            z,
          ];
          segments.push({
            type: 'link',
            points: [
              topPt,
              [topPt[0] - loopRadiusX * 0.4, area.y, z + 0.15],
              botNext,
            ],
            feedMmMin: linkFeed,
          });
        } else {
          curPos = cutPts[cutPts.length - 1];
        }
      }

      const perimLoop = buildPerimeterPoints(area, z, -dc / 2, 4);
      segments.push({
        type: 'cut',
        points: perimLoop,
        feedMmMin: feedMmMin * 0.9,
        engagementAngleDeg: 32,
      });
      curPos = [perimLoop[perimLoop.length - 1][0], perimLoop[perimLoop.length - 1][1], zSafe];
      segments.push({
        type: 'rapid',
        points: [perimLoop[perimLoop.length - 1], curPos],
        feedMmMin: rapidFeedMmMin,
      });
    }
    effectiveEngagementDeg = Math.min(55, effectiveEngagementDeg);
  }
  // 6. ADAPTIVE CLEARING
  else if (area.cycle === 'adaptive_clearing') {
    const islandFactor = 1 - Math.min(0.8, Math.max(0, area.islandAreaRatio ?? 0));
    removedVolumeMm3 = area.width * area.length * totalDepth * islandFactor;
    let curPos: [number, number, number] = [area.x, area.y, zSafe + 15];

    const maxHalf = Math.max(2, Math.min(area.width, area.length) / 2 - dc / 2);
    const rings = Math.max(2, Math.min(18, Math.ceil(maxHalf / Math.max(0.4, ae))));

    for (let li = 0; li < axialLevels.length; li++) {
      const z = axialLevels[li];
      const zPrev = li === 0 ? area.zTop + 1.0 : axialLevels[li - 1];

      const helixR = Math.max(0.5, Math.min(dc * 0.35, maxHalf * 0.6));
      const rampPts: [number, number, number][] = [];
      for (let h = 0; h <= 14; h++) {
        const th = (h / 14) * Math.PI * 4;
        const hz = zPrev - (h / 14) * (zPrev - z);
        rampPts.push([
          Number((area.x + helixR * Math.cos(th)).toFixed(3)),
          Number((area.y + helixR * Math.sin(th)).toFixed(3)),
          Number(hz.toFixed(3)),
        ]);
      }
      segments.push({
        type: 'rapid',
        points: [curPos, [rampPts[0][0], rampPts[0][1], zSafe]],
        feedMmMin: rapidFeedMmMin,
      });
      segments.push({
        type: 'ramp',
        points: rampPts,
        feedMmMin: rampFeed,
      });

      for (let r = 1; r <= rings; r++) {
        const frac = r / rings;
        const ringArea: MachiningArea = {
          ...area,
          width: Math.max(dc + 1, area.width * frac),
          length: Math.max(dc + 1, area.length * frac),
        };
        const ringPts = buildPerimeterPoints(ringArea, z, -dc / 2, 4);
        segments.push({
          type: 'cut',
          points: ringPts,
          feedMmMin,
          engagementAngleDeg: Math.min(68, effectiveEngagementDeg),
        });
        curPos = ringPts[ringPts.length - 1];
      }
      segments.push({
        type: 'rapid',
        points: [curPos, [curPos[0], curPos[1], zSafe]],
        feedMmMin: rapidFeedMmMin,
      });
      curPos = [curPos[0], curPos[1], zSafe];
    }
    effectiveEngagementDeg = Math.min(68, effectiveEngagementDeg);
  }
  // 7. HIGH-FEED, FACE MILL ZIG, & CONVENTIONAL POCKET (ZIG-ZAG)
  else {
    const islandFactor = 1 - Math.min(0.8, Math.max(0, area.islandAreaRatio ?? 0));
    removedVolumeMm3 = area.width * area.length * totalDepth * islandFactor;
    const isFace =
      area.featureType === 'face' ||
      area.cycle === 'high_feed' ||
      area.cycle === 'face_mill_zig';
    const xMargin = isFace ? dc * 0.45 : -dc * 0.5;
    const ySpan = Math.max(1, area.length + (isFace ? dc * 0.2 : -dc));
    const stepY = Math.max(0.4, ae);
    const numPasses = Math.max(1, Math.min(60, Math.ceil(ySpan / stepY)));
    const xLeft = area.x - area.width / 2 - xMargin;
    const xRight = area.x + area.width / 2 + xMargin;
    const yStart = area.y - ySpan / 2;

    let curPos: [number, number, number] = [xLeft, yStart, zSafe + 15];

    for (let li = 0; li < axialLevels.length; li++) {
      const z = axialLevels[li];
      const firstPt: [number, number, number] = [xLeft, yStart, z];
      segments.push({
        type: 'rapid',
        points: [curPos, [firstPt[0], firstPt[1], zSafe]],
        feedMmMin: rapidFeedMmMin,
      });
      segments.push({
        type: 'ramp',
        points: [[firstPt[0], firstPt[1], area.zTop + 1.0], firstPt],
        feedMmMin: rampFeed,
      });

      for (let p = 0; p < numPasses; p++) {
        const y = yStart + (numPasses > 1 ? (p / (numPasses - 1)) * ySpan : 0);
        const forward = p % 2 === 0;
        const p0: [number, number, number] = [forward ? xLeft : xRight, Number(y.toFixed(3)), z];
        const p1: [number, number, number] = [forward ? xRight : xLeft, Number(y.toFixed(3)), z];
        segments.push({
          type: 'cut',
          points: [p0, p1],
          feedMmMin,
          engagementAngleDeg: effectiveEngagementDeg,
        });

        if (p < numPasses - 1) {
          const yNext = yStart + ((p + 1) / (numPasses - 1)) * ySpan;
          const midX = p1[0] + (forward ? 1.5 : -1.5);
          segments.push({
            type: 'link',
            points: [
              p1,
              [midX, Number(((y + yNext) / 2).toFixed(3)), z],
              [p1[0], Number(yNext.toFixed(3)), z],
            ],
            feedMmMin:
              area.cycle === 'high_feed' || area.cycle === 'face_mill_zig'
                ? feedMmMin
                : linkFeed,
          });
        } else {
          curPos = p1;
        }
      }
      segments.push({
        type: 'rapid',
        points: [curPos, [curPos[0], curPos[1], zSafe]],
        feedMmMin: rapidFeedMmMin,
      });
      curPos = [curPos[0], curPos[1], zSafe];
    }
  }

  let cutLengthMm = 0;
  let rampLengthMm = 0;
  let linkLengthMm = 0;
  let rapidLengthMm = 0;

  for (const seg of segments) {
    const l = polylineLength(seg.points);
    if (seg.type === 'cut') cutLengthMm += l;
    else if (seg.type === 'ramp') rampLengthMm += l;
    else if (seg.type === 'link') linkLengthMm += l;
    else rapidLengthMm += l;
  }

  return {
    segments,
    cutLengthMm: Number(cutLengthMm.toFixed(2)),
    rampLengthMm: Number(rampLengthMm.toFixed(2)),
    linkLengthMm: Number(linkLengthMm.toFixed(2)),
    rapidLengthMm: Number(rapidLengthMm.toFixed(2)),
    removedVolumeCm3: Number((removedVolumeMm3 / 1000).toFixed(3)),
    effectiveEngagementDeg: Number(effectiveEngagementDeg.toFixed(1)),
    passCount: axialLevels.length,
  };
}
