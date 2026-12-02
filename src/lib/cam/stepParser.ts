import {
  StepParseDiagnostics,
  ToolCategory,
  ToolDefinition,
  ToolProfilePoint,
} from './types';

interface StepEntity {
  id: number;
  type: string;
  rawArgs: string;
}

export interface MeshProfileBin {
  z: number;
  maxR: number;
}

export interface StepParseInput {
  fileName: string;
  stepContent?: string;
  headerText?: string;
  meshProfileBins?: MeshProfileBin[];
  boundingBox?: {
    min: [number, number, number];
    max: [number, number, number];
  };
}

/**
 * Extracts a 64-slice axial radial profile from a 3D triangle mesh vertex array.
 * Works on raw Float32Array positions [x0, y0, z0, x1, y1, z1, ...].
 */
export function extractProfileFromVertices(
  positions: ArrayLike<number>,
  numBins = 64
): {
  bins: MeshProfileBin[];
  axis: 'X' | 'Y' | 'Z';
  boundingBox: { min: [number, number, number]; max: [number, number, number] };
} {
  const count = Math.floor(positions.length / 3);
  if (count === 0) {
    return {
      bins: [],
      axis: 'Z',
      boundingBox: { min: [0, 0, 0], max: [0, 0, 0] },
    };
  }

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const spanZ = maxZ - minZ;

  // Principal spindle axis is the axis with the largest span
  let axis: 'X' | 'Y' | 'Z' = 'Z';
  let axisIdx = 2;
  let minA = minZ;
  let maxA = maxZ;
  if (spanX > spanY && spanX > spanZ) {
    axis = 'X';
    axisIdx = 0;
    minA = minX;
    maxA = maxX;
  } else if (spanY > spanX && spanY > spanZ) {
    axis = 'Y';
    axisIdx = 1;
    minA = minY;
    maxA = maxY;
  }

  // Estimate center on radial plane
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  const center = [cx, cy, cz];

  const oal = Math.max(0.1, maxA - minA);
  const binMaxR = new Array<number>(numBins).fill(0);

  // Check whether tip is at minA or maxA (shank usually has larger or equal radius at top,
  // or if bottom quarter avg radius < top quarter avg radius, minA is tip; if reversed, flip)
  let lowSum = 0,
    lowCnt = 0,
    highSum = 0,
    highCnt = 0;

  for (let i = 0; i < count; i++) {
    const p = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const a = p[axisIdx] - minA;
    const uIdx = (axisIdx + 1) % 3;
    const vIdx = (axisIdx + 2) % 3;
    const r = Math.hypot(p[uIdx] - center[uIdx], p[vIdx] - center[vIdx]);
    if (a < oal * 0.25) {
      lowSum += r;
      lowCnt++;
    } else if (a > oal * 0.75) {
      highSum += r;
      highCnt++;
    }
  }
  const lowAvg = lowCnt > 0 ? lowSum / lowCnt : 0;
  const highAvg = highCnt > 0 ? highSum / highCnt : 0;
  // Normally tool tip is at minA (z=0), shank at maxA (z=OAL), where lowAvg <= highAvg
  // Only flip if lowAvg is significantly larger than highAvg (e.g. inverted STEP export)
  const flip = highAvg > 0 && lowAvg > highAvg * 1.45;

  for (let i = 0; i < count; i++) {
    const p = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const zNorm = flip ? maxA - p[axisIdx] : p[axisIdx] - minA;
    const uIdx = (axisIdx + 1) % 3;
    const vIdx = (axisIdx + 2) % 3;
    const r = Math.hypot(p[uIdx] - center[uIdx], p[vIdx] - center[vIdx]);
    const binIdx = Math.min(
      numBins - 1,
      Math.max(0, Math.floor((zNorm / oal) * (numBins - 1)))
    );
    if (r > binMaxR[binIdx]) binMaxR[binIdx] = r;
  }

  // Fill empty interior bins via nearest valid neighbor interpolation
  for (let b = 0; b < numBins; b++) {
    if (binMaxR[b] === 0) {
      let prev = b - 1;
      while (prev >= 0 && binMaxR[prev] === 0) prev--;
      let next = b + 1;
      while (next < numBins && binMaxR[next] === 0) next++;
      if (prev >= 0 && next < numBins) {
        binMaxR[b] = (binMaxR[prev] + binMaxR[next]) / 2;
      } else if (prev >= 0) {
        binMaxR[b] = binMaxR[prev];
      } else if (next < numBins) {
        binMaxR[b] = binMaxR[next];
      }
    }
  }

  const bins: MeshProfileBin[] = binMaxR.map((maxR, idx) => ({
    z: Number(((idx / (numBins - 1)) * oal).toFixed(3)),
    maxR: Number(maxR.toFixed(4)),
  }));

  return {
    bins,
    axis,
    boundingBox: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    },
  };
}

function splitTopLevelArgs(raw: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let inQuote = false;
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "'" && raw[i - 1] !== '\\') {
      inQuote = !inQuote;
    } else if (!inQuote) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        args.push(raw.slice(start, i).trim());
        start = i + 1;
      }
    }
  }
  const tail = raw.slice(start).trim();
  if (tail.length > 0) args.push(tail);
  return args;
}

function parseRefId(token: string | undefined): number | null {
  if (!token) return null;
  const m = token.trim().match(/^#(\d+)$/);
  return m ? Number(m[1]) : null;
}

function parseStringArg(token: string | undefined): string {
  if (!token) return '';
  return token.trim().replace(/^'|'$/g, '').trim();
}

function parseNumTuple(token: string | undefined): number[] {
  if (!token) return [];
  const inner = token.trim().replace(/^\(|\)$/g, '');
  if (!inner) return [];
  return inner.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
}

function parseStepEntities(stepText: string): Map<number, StepEntity> {
  const entities = new Map<number, StepEntity>();
  // Remove ISO comments /* ... */
  const cleaned = stepText.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const dataIdx = cleaned.indexOf('DATA;');
  const endIdx = cleaned.indexOf('ENDSEC;', dataIdx > 0 ? dataIdx : 0);
  const body =
    dataIdx >= 0
      ? cleaned.slice(dataIdx + 5, endIdx > dataIdx ? endIdx : undefined)
      : cleaned;

  const statements = body.split(';');
  for (const stmt of statements) {
    const trimmed = stmt.trim();
    if (!trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^#(\d+)\s*=\s*([A-Z0-9_]+)\s*\(([\s\S]*)\)$/);
    if (!match) continue;
    const id = Number(match[1]);
    const type = match[2];
    const rawArgs = match[3];
    entities.set(id, { id, type, rawArgs });
  }
  return entities;
}

function classifyTool(
  fileName: string,
  productName: string,
  diameterMm: number,
  cornerRadiusMm: number,
  tipAngleDeg: number | undefined,
  shankDiameterMm: number,
  fluteLengthMm: number,
  overallLengthMm: number
): { category: ToolCategory; leadAngleDeg: number; flutes: number } {
  const hint = `${fileName} ${productName}`.toUpperCase();

  if (hint.includes('BACKCHAMFER') || hint.includes('BACK_CHAMFER') || hint.includes('BACK-CHAMFER')) {
    return { category: 'backchamfer', leadAngleDeg: 45, flutes: 4 };
  }
  if (hint.includes('THREADMILL') || hint.includes('THREAD_MILL') || hint.includes('UNF') || hint.includes('M2.5')) {
    return { category: 'threadmill', leadAngleDeg: 60, flutes: 3 };
  }
  if (hint.includes('REAMER') || hint.includes('REAM')) {
    return { category: 'reamer', leadAngleDeg: 45, flutes: 6 };
  }
  if (hint.includes('FORMTOOL') || hint.includes('FORM_TOOL')) {
    return { category: 'formtool', leadAngleDeg: 90, flutes: 2 };
  }
  if (hint.includes('HIGH-FEED') || hint.includes('HIGH_FEED') || hint.includes('HFM') || hint.includes('HIGHFEED')) {
    return { category: 'high_feed', leadAngleDeg: 17, flutes: diameterMm >= 20 ? 4 : 3 };
  }
  if (hint.includes('CHAMFER') || hint.includes('90_CHAMFER') || (tipAngleDeg && tipAngleDeg >= 80 && tipAngleDeg <= 105)) {
    return { category: 'chamfer', leadAngleDeg: 45, flutes: 4 };
  }
  if (hint.includes('DRILL') || (tipAngleDeg && tipAngleDeg >= 115 && tipAngleDeg <= 155)) {
    return { category: 'drill', leadAngleDeg: (tipAngleDeg ?? 141) / 2, flutes: 2 };
  }
  if (hint.includes('BALL') || (cornerRadiusMm > 0 && Math.abs(cornerRadiusMm - diameterMm / 2) < 0.15)) {
    return { category: 'ballnose', leadAngleDeg: 90, flutes: diameterMm <= 4 ? 2 : 4 };
  }
  if (hint.includes('BULLNOSE') || hint.includes('BULL') || (cornerRadiusMm >= 0.1 && cornerRadiusMm < diameterMm / 2 - 0.1)) {
    if (diameterMm >= 16 && cornerRadiusMm >= 0.7 && fluteLengthMm <= 4) {
      return { category: 'high_feed', leadAngleDeg: 18, flutes: 4 };
    }
    return { category: 'bullnose', leadAngleDeg: 90, flutes: diameterMm >= 8 ? 4 : 3 };
  }
  if (fluteLengthMm > 0 && overallLengthMm > 0 && diameterMm >= 18 && fluteLengthMm <= 3 && cornerRadiusMm >= 0.5) {
    return { category: 'high_feed', leadAngleDeg: 18, flutes: 4 };
  }
  if (shankDiameterMm > 0 && diameterMm <= 6 && flutesEstimate(diameterMm) <= 4) {
    return { category: 'endmill', leadAngleDeg: 90, flutes: flutesEstimate(diameterMm) };
  }
  return { category: 'endmill', leadAngleDeg: 90, flutes: flutesEstimate(diameterMm) };
}

function flutesEstimate(diameterMm: number): number {
  if (diameterMm <= 2.5) return 2;
  if (diameterMm <= 6) return 4;
  if (diameterMm <= 16) return 4;
  return 5;
}

function deriveToolDimensionsFromProfile(
  profile: ToolProfilePoint[],
  conicalTipAngle?: number,
  toroidalMinorR?: number
): {
  diameterMm: number;
  shankDiameterMm: number;
  fluteLengthMm: number;
  neckDiameterMm?: number;
  workingLengthMm?: number;
  cornerRadiusMm: number;
  tipAngleDeg?: number;
  overallLengthMm: number;
} {
  if (profile.length === 0) {
    return {
      diameterMm: 10,
      shankDiameterMm: 10,
      fluteLengthMm: 22,
      cornerRadiusMm: 0,
      overallLengthMm: 72,
    };
  }

  const sorted = [...profile].sort((a, b) => a.z - b.z);
  const oal = sorted[sorted.length - 1].z;

  // Shank is top 20% of OAL
  const shankPts = sorted.filter((p) => p.z >= oal * 0.78);
  const shankR = shankPts.length > 0 ? Math.max(...shankPts.map((p) => p.r)) : sorted[sorted.length - 1].r;
  const shankDiameterMm = Number((shankR * 2).toFixed(3));

  // Cutting zone is lower section: find the first cutting plateau above tip ramp
  // Handles both dense 64-bin mesh profiles and sparse B-Rep transition circle profiles.
  const nonZeroPts = sorted.filter((p) => p.r > 0.15 && p.z < oal * 0.72);
  let cutR = shankR;
  if (nonZeroPts.length > 0) {
    // Check if there is a stepped smaller cutting section below the shank (common on small drills/endmills)
    const lowerCutCandidates = nonZeroPts.filter((p) => p.z <= oal * 0.36);
    if (lowerCutCandidates.length > 0) {
      // Take the plateau radius in the lower cutting zone: ignore the very first point if it's a cone/fillet smaller than the next point
      let candidateR = lowerCutCandidates[0].r;
      for (let i = 0; i < lowerCutCandidates.length; i++) {
        const pt = lowerCutCandidates[i];
        // Stop before a sudden upward step to shankR
        if (i > 0 && pt.r > candidateR * 1.12 && Math.abs(pt.r - shankR) < shankR * 0.08) {
          break;
        }
        if (pt.r >= candidateR * 0.96) {
          candidateR = pt.r;
        }
      }
      cutR = candidateR;
    } else {
      // Sparse profile where first non-tip circle is at fluteLen (e.g. z between 36% and 70% of OAL)
      cutR = nonZeroPts[0].r;
    }
  }

  const diameterMm = Number((cutR * 2).toFixed(3));

  // Detect flute length: where radius transitions away from cutR (either drops to neck or steps up to shank)
  let fluteLengthMm = Number((oal * 0.35).toFixed(2));
  let neckDiameterMm: number | undefined;
  let workingLengthMm: number | undefined;

  const tol = Math.max(0.08, cutR * 0.035);
  let enteredCutPlateau = false;
  let fluteEndZ = 0;

  for (let i = 0; i < sorted.length; i++) {
    const pt = sorted[i];
    if (!enteredCutPlateau && Math.abs(pt.r - cutR) <= tol) {
      enteredCutPlateau = true;
      fluteEndZ = pt.z;
    } else if (enteredCutPlateau) {
      if (Math.abs(pt.r - cutR) <= tol) {
        fluteEndZ = pt.z;
      } else if (pt.z > 1.0) {
        fluteLengthMm = Number(fluteEndZ.toFixed(2));
        // Check if there's a relieved neck between fluteEndZ and shank
        if (pt.r < cutR - tol) {
          neckDiameterMm = Number((pt.r * 2).toFixed(3));
          const shankStart = sorted.find((s) => s.z > pt.z && Math.abs(s.r - shankR) <= tol);
          if (shankStart) {
            workingLengthMm = Number(shankStart.z.toFixed(2));
          }
        }
        break;
      }
    }
  }

  // Clamp fluteLength sensibly
  if (fluteLengthMm <= 0.2 || fluteLengthMm >= oal * 0.92) {
    fluteLengthMm = Number(Math.min(oal * 0.45, Math.max(diameterMm * 1.5, 4)).toFixed(2));
  }

  // Estimate tip angle if z=0 starts near r=0 and ramps linearly
  let tipAngleDeg = conicalTipAngle;
  if (!tipAngleDeg && sorted.length >= 4 && sorted[0].r < cutR * 0.2) {
    const rampPt = sorted.find((p) => p.z > 0.2 && p.r >= cutR * 0.4 && p.r <= cutR * 0.95);
    if (rampPt && rampPt.r > 0.05) {
      const halfAngleRad = Math.atan2(rampPt.r - sorted[0].r, rampPt.z - sorted[0].z);
      const deg = (halfAngleRad * 2 * 180) / Math.PI;
      if (deg >= 55 && deg <= 160) {
        tipAngleDeg = Number(deg.toFixed(1));
      }
    }
  }

  const cornerRadiusMm =
    toroidalMinorR !== undefined && toroidalMinorR > 0
      ? Number(toroidalMinorR.toFixed(3))
      : 0;

  return {
    diameterMm,
    shankDiameterMm,
    fluteLengthMm,
    neckDiameterMm,
    workingLengthMm,
    cornerRadiusMm,
    tipAngleDeg,
    overallLengthMm: Number(oal.toFixed(2)),
  };
}

/**
 * Parses an uploaded .STEP / .STP file (via ASCII ISO-10303-21 entities and/or client OCCT WASM mesh bins)
 * and extracts a complete ToolDefinition with 2D radial cross-section profile.
 */
export function parseStepTool(input: StepParseInput): {
  tool: ToolDefinition;
  diagnostics: StepParseDiagnostics;
} {
  const warnings: string[] = [];
  const text = input.stepContent ?? input.headerText ?? '';
  const entities = input.stepContent ? parseStepEntities(input.stepContent) : new Map<number, StepEntity>();

  // Detect unit scale
  let unitScale = 1.0;
  if (/CONVERSION_BASED_UNIT\s*\(\s*'INCH'/i.test(text)) {
    unitScale = 25.4;
    warnings.push('STEP file uses INCH units; converted automatically to millimeters (×25.4).');
  }

  // Extract PRODUCT name
  let productName = '';
  for (const ent of entities.values()) {
    if (ent.type === 'PRODUCT') {
      const args = splitTopLevelArgs(ent.rawArgs);
      productName = parseStringArg(args[0]) || parseStringArg(args[1]);
      if (productName) break;
    }
  }
  if (!productName) {
    const prodMatch = text.match(/PRODUCT\s*\(\s*'([^']+)'/i);
    if (prodMatch) productName = prodMatch[1];
  }

  // Case A: Client-side OpenCASCADE WASM provided accurate mesh profile bins
  if (input.meshProfileBins && input.meshProfileBins.length >= 6) {
    const profile: ToolProfilePoint[] = input.meshProfileBins.map((b) => ({
      z: Number((b.z * unitScale).toFixed(3)),
      r: Number((b.maxR * unitScale).toFixed(3)),
    }));

    // Also inspect STEP entities for exact analytical toroidal radius or conical tip angle
    let conicalTipAngle: number | undefined;
    let toroidalMinorR: number | undefined;
    const surfaceTypesFound = new Set<string>();

    for (const ent of entities.values()) {
      if (ent.type === 'TOROIDAL_SURFACE') {
        surfaceTypesFound.add('TOROIDAL_SURFACE');
        const args = splitTopLevelArgs(ent.rawArgs);
        const minor = Number(args[3]) * unitScale;
        if (Number.isFinite(minor) && minor > 0 && minor < 15) {
          toroidalMinorR = minor;
        }
      } else if (ent.type === 'CONICAL_SURFACE') {
        surfaceTypesFound.add('CONICAL_SURFACE');
        const args = splitTopLevelArgs(ent.rawArgs);
        const halfRad = Number(args[3]);
        if (Number.isFinite(halfRad) && halfRad > 0.1 && halfRad < 1.55) {
          conicalTipAngle = Number(((halfRad * 2 * 180) / Math.PI).toFixed(1));
        }
      } else if (ent.type === 'CYLINDRICAL_SURFACE') {
        surfaceTypesFound.add('CYLINDRICAL_SURFACE');
      }
    }

    const dims = deriveToolDimensionsFromProfile(profile, conicalTipAngle, toroidalMinorR);
    const cls = classifyTool(
      input.fileName,
      productName,
      dims.diameterMm,
      dims.cornerRadiusMm,
      dims.tipAngleDeg,
      dims.shankDiameterMm,
      dims.fluteLengthMm,
      dims.overallLengthMm
    );

    const cleanName =
      productName ||
      input.fileName.replace(/\.(step|stp)$/i, '').replace(/[_]+/g, ' ');

    const tool: ToolDefinition = {
      id: `step-${Date.now().toString(36)}`,
      toolNumber: 'T-STEP',
      name: cleanName,
      category: cls.category,
      diameterMm: dims.diameterMm,
      cornerRadiusMm: dims.cornerRadiusMm,
      tipAngleDeg: dims.tipAngleDeg,
      fluteLengthMm: dims.fluteLengthMm,
      neckDiameterMm: dims.neckDiameterMm,
      workingLengthMm: dims.workingLengthMm,
      shankDiameterMm: dims.shankDiameterMm,
      overallLengthMm: dims.overallLengthMm,
      flutes: cls.flutes,
      leadAngleDeg: cls.leadAngleDeg,
      holder: `TENDO P HSK A63 D${Math.max(4, Math.round(dims.shankDiameterMm))}X85`,
      grade: 'Tungaloy AH725 (PVD AlTiN)',
      toolCostINR: dims.diameterMm >= 20 ? 6800 : dims.diameterMm >= 10 ? 3200 : 1850,
      edgesPerTool: cls.category === 'high_feed' ? 8 : 2,
      stepSource: 'imported_step',
      profile,
      stepWarnings: warnings,
    };

    return {
      tool,
      diagnostics: {
        fileName: input.fileName,
        sourceMethod: 'occt_wasm_and_step',
        entityCount: entities.size,
        unitScale,
        detectedAxis: 'Z',
        productName: productName || undefined,
        surfaceTypesFound: Array.from(surfaceTypesFound),
        warnings,
      },
    };
  }

  // Case B: Pure TypeScript ISO-10303-21 STEP B-Rep entity extraction
  const points = new Map<number, [number, number, number]>();
  const placements = new Map<number, [number, number, number]>();
  const surfaceTypesFound = new Set<string>();

  for (const ent of entities.values()) {
    if (ent.type === 'CARTESIAN_POINT') {
      const args = splitTopLevelArgs(ent.rawArgs);
      const coords = parseNumTuple(args[1]);
      if (coords.length === 3) {
        points.set(ent.id, [
          coords[0] * unitScale,
          coords[1] * unitScale,
          coords[2] * unitScale,
        ]);
      }
    }
  }

  for (const ent of entities.values()) {
    if (ent.type === 'AXIS2_PLACEMENT_3D' || ent.type === 'AXIS1_PLACEMENT') {
      const args = splitTopLevelArgs(ent.rawArgs);
      const ptId = parseRefId(args[1]);
      if (ptId !== null && points.has(ptId)) {
        placements.set(ent.id, points.get(ptId)!);
      }
    }
  }

  // Determine principal axis across all Cartesian points
  const allPts = Array.from(points.values());
  if (allPts.length === 0) {
    warnings.push(
      'No CARTESIAN_POINT entities found in STEP text; generated fallback profile from filename.'
    );
    const fallbackDia = extractDiameterFromFilename(input.fileName) ?? 10;
    const fallbackOal = Math.max(40, fallbackDia * 5);
    const fallbackProfile: ToolProfilePoint[] = [
      { z: 0, r: fallbackDia / 2 },
      { z: fallbackDia * 2, r: fallbackDia / 2 },
      { z: fallbackOal, r: fallbackDia / 2 },
    ];
    const cls = classifyTool(input.fileName, productName, fallbackDia, 0, undefined, fallbackDia, fallbackDia * 2, fallbackOal);
    return {
      tool: {
        id: `step-${Date.now().toString(36)}`,
        toolNumber: 'T-STEP',
        name: input.fileName.replace(/\.(step|stp)$/i, ''),
        category: cls.category,
        diameterMm: fallbackDia,
        cornerRadiusMm: 0,
        fluteLengthMm: fallbackDia * 2,
        shankDiameterMm: fallbackDia,
        overallLengthMm: fallbackOal,
        flutes: cls.flutes,
        leadAngleDeg: cls.leadAngleDeg,
        holder: 'TENDO P HSK A63 D12X85',
        grade: 'Tungaloy AH725 (PVD AlTiN)',
        toolCostINR: 2400,
        edgesPerTool: 2,
        stepSource: 'imported_step',
        profile: fallbackProfile,
        stepWarnings: warnings,
      },
      diagnostics: {
        fileName: input.fileName,
        sourceMethod: 'pure_ts_step',
        entityCount: entities.size,
        unitScale,
        detectedAxis: 'Z',
        productName: productName || undefined,
        surfaceTypesFound: [],
        warnings,
      },
    };
  }

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const [x, y, z] of allPts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const spanZ = maxZ - minZ;

  let detectedAxis: 'X' | 'Y' | 'Z' = 'Z';
  let axisIdx: 0 | 1 | 2 = 2;
  let minA = minZ;
  let maxA = maxZ;
  if (spanX > spanY && spanX > spanZ) {
    detectedAxis = 'X';
    axisIdx = 0;
    minA = minX;
    maxA = maxX;
  } else if (spanY > spanX && spanY > spanZ) {
    detectedAxis = 'Y';
    axisIdx = 1;
    minA = minY;
    maxA = maxY;
  }

  const profileSamples: ToolProfilePoint[] = [];
  let conicalTipAngle: number | undefined;
  let toroidalMinorR: number | undefined;

  for (const ent of entities.values()) {
    if (ent.type === 'CIRCLE') {
      surfaceTypesFound.add('CIRCLE');
      const args = splitTopLevelArgs(ent.rawArgs);
      const plId = parseRefId(args[1]);
      const r = Number(args[2]) * unitScale;
      const pl = plId !== null ? placements.get(plId) : undefined;
      if (pl && Number.isFinite(r) && r >= 0) {
        profileSamples.push({ z: pl[axisIdx] - minA, r });
      }
    } else if (ent.type === 'CYLINDRICAL_SURFACE') {
      surfaceTypesFound.add('CYLINDRICAL_SURFACE');
      const args = splitTopLevelArgs(ent.rawArgs);
      const plId = parseRefId(args[1]);
      const r = Number(args[2]) * unitScale;
      const pl = plId !== null ? placements.get(plId) : undefined;
      if (pl && Number.isFinite(r) && r > 0) {
        profileSamples.push({ z: pl[axisIdx] - minA, r });
      }
    } else if (ent.type === 'TOROIDAL_SURFACE') {
      surfaceTypesFound.add('TOROIDAL_SURFACE');
      const args = splitTopLevelArgs(ent.rawArgs);
      const plId = parseRefId(args[1]);
      const major = Number(args[2]) * unitScale;
      const minor = Number(args[3]) * unitScale;
      const pl = plId !== null ? placements.get(plId) : undefined;
      if (Number.isFinite(minor) && minor > 0 && minor < 15) {
        toroidalMinorR = minor;
      }
      if (pl && Number.isFinite(major) && Number.isFinite(minor)) {
        profileSamples.push({ z: pl[axisIdx] - minA, r: major + minor });
      }
    } else if (ent.type === 'CONICAL_SURFACE') {
      surfaceTypesFound.add('CONICAL_SURFACE');
      const args = splitTopLevelArgs(ent.rawArgs);
      const plId = parseRefId(args[1]);
      const r = Number(args[2]) * unitScale;
      const halfAngleRad = Number(args[3]);
      const pl = plId !== null ? placements.get(plId) : undefined;
      if (Number.isFinite(halfAngleRad) && halfAngleRad > 0.1 && halfAngleRad < 1.55) {
        conicalTipAngle = Number(((halfAngleRad * 2 * 180) / Math.PI).toFixed(1));
      }
      if (pl && Number.isFinite(r)) {
        profileSamples.push({ z: pl[axisIdx] - minA, r });
      }
    }
  }

  // Merge Cartesian point radial envelopes so profiles without CIRCLEs still work
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  const center = [cx, cy, cz];
  const uIdx = (axisIdx + 1) % 3;
  const vIdx = (axisIdx + 2) % 3;
  for (const pt of allPts) {
    const r = Math.hypot(pt[uIdx] - center[uIdx], pt[vIdx] - center[vIdx]);
    const zVal = pt[axisIdx] - minA;
    if (r > 0.01 || zVal < 0.1) {
      profileSamples.push({ z: zVal, r });
    }
  }

  // Quantize into clean sorted profile points grouped by 0.1 mm axial slices
  const sliceMap = new Map<number, number>();
  for (const s of profileSamples) {
    const key = Math.round(s.z * 10) / 10;
    const prev = sliceMap.get(key) ?? 0;
    if (s.r > prev) sliceMap.set(key, Number(s.r.toFixed(4)));
  }
  const oal = Number((maxA - minA).toFixed(2));
  if (!sliceMap.has(0)) sliceMap.set(0, 0);
  if (!sliceMap.has(oal)) {
    const topR = Math.max(...Array.from(sliceMap.values()));
    sliceMap.set(oal, topR);
  }

  const profile: ToolProfilePoint[] = Array.from(sliceMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([z, r]) => ({ z, r }));

  const dims = deriveToolDimensionsFromProfile(profile, conicalTipAngle, toroidalMinorR);
  const cls = classifyTool(
    input.fileName,
    productName,
    dims.diameterMm,
    dims.cornerRadiusMm,
    dims.tipAngleDeg,
    dims.shankDiameterMm,
    dims.fluteLengthMm,
    dims.overallLengthMm
  );

  const cleanName =
    productName ||
    input.fileName.replace(/\.(step|stp)$/i, '').replace(/[_]+/g, ' ');

  const tool: ToolDefinition = {
    id: `step-${Date.now().toString(36)}`,
    toolNumber: 'T-STEP',
    name: cleanName,
    category: cls.category,
    diameterMm: dims.diameterMm,
    cornerRadiusMm: dims.cornerRadiusMm,
    tipAngleDeg: dims.tipAngleDeg,
    fluteLengthMm: dims.fluteLengthMm,
    neckDiameterMm: dims.neckDiameterMm,
    workingLengthMm: dims.workingLengthMm,
    shankDiameterMm: dims.shankDiameterMm,
    overallLengthMm: dims.overallLengthMm,
    flutes: cls.flutes,
    leadAngleDeg: cls.leadAngleDeg,
    holder: `TENDO P HSK A63 D${Math.max(4, Math.round(dims.shankDiameterMm))}X85`,
    grade: 'Tungaloy AH725 (PVD AlTiN)',
    toolCostINR: dims.diameterMm >= 20 ? 6800 : dims.diameterMm >= 10 ? 3200 : 1850,
    edgesPerTool: cls.category === 'high_feed' ? 8 : 2,
    stepSource: 'imported_step',
    profile,
    stepWarnings: warnings,
  };

  return {
    tool,
    diagnostics: {
      fileName: input.fileName,
      sourceMethod: 'pure_ts_step',
      entityCount: entities.size,
      unitScale,
      detectedAxis,
      productName: productName || undefined,
      surfaceTypesFound: Array.from(surfaceTypesFound),
      warnings,
    },
  };
}

function extractDiameterFromFilename(name: string): number | null {
  const m = name.match(/(?:D|DIA|Ø)\s*(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : null;
}
