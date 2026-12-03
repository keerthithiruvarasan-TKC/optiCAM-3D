export interface PartSubMesh {
  name?: string;
  color?: [number, number, number];
  positions: Float32Array;
  normals?: Float32Array;
  indices?: Uint32Array;
}

export interface DetectedCadFeature {
  type: 'top_face' | 'pocket_floor' | 'through_hole' | 'outer_contour';
  zLevelMm: number; // relative to part top = 0 (negative downward)
  xCenterMm: number;
  yCenterMm: number;
  widthMm: number;
  lengthMm: number;
  holeCount?: number;
  holeDiaMm?: number;
}

export interface ParsedPartMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices?: Uint32Array;
  subMeshes?: PartSubMesh[];
  boundingBox: {
    min: [number, number, number];
    max: [number, number, number];
  };
  partBounds: {
    lengthX: number;
    widthY: number;
    heightZ: number;
  };
  triangleCount: number;
  volumeCm3: number;
  detectedFeatures?: DetectedCadFeature[];
}

function computeBoundsAndVolume(positions: Float32Array): {
  min: [number, number, number];
  max: [number, number, number];
  partBounds: { lengthX: number; widthY: number; heightZ: number };
  volumeCm3: number;
} {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  const vertCount = Math.floor(positions.length / 3);
  for (let i = 0; i < vertCount; i++) {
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

  if (!Number.isFinite(minX)) {
    return {
      min: [0, 0, 0],
      max: [100, 60, 20],
      partBounds: { lengthX: 100, widthY: 60, heightZ: 20 },
      volumeCm3: 120,
    };
  }

  // Signed tetrahedron volume sum for closed triangle meshes
  let signedVolMm3 = 0;
  const triCount = Math.floor(vertCount / 3);
  for (let t = 0; t < triCount; t++) {
    const b = t * 9;
    const x1 = positions[b],
      y1 = positions[b + 1],
      z1 = positions[b + 2];
    const x2 = positions[b + 3],
      y2 = positions[b + 4],
      z2 = positions[b + 5];
    const x3 = positions[b + 6],
      y3 = positions[b + 7],
      z3 = positions[b + 8];
    signedVolMm3 +=
      (x1 * (y2 * z3 - y3 * z2) -
        x2 * (y1 * z3 - y3 * z1) +
        x3 * (y1 * z2 - y2 * z1)) /
      6.0;
  }

  // Sort dimensions so lengthX >= widthY >= heightZ for intuitive stock alignment
  const spans = [
    Math.max(1, maxX - minX),
    Math.max(1, maxY - minY),
    Math.max(1, maxZ - minZ),
  ].sort((a, b) => b - a);

  const bboxVolCm3 = (spans[0] * spans[1] * spans[2]) / 1000;
  const meshVolCm3 = Math.abs(signedVolMm3) / 1000;

  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    partBounds: {
      lengthX: Number(spans[0].toFixed(2)),
      widthY: Number(spans[1].toFixed(2)),
      heightZ: Number(spans[2].toFixed(2)),
    },
    volumeCm3: Number(
      (meshVolCm3 > 0.05 && meshVolCm3 <= bboxVolCm3 * 1.1 ? meshVolCm3 : bboxVolCm3 * 0.65).toFixed(2)
    ),
  };
}

/**
 * Parses both Binary STL and ASCII STL 3D component or tool meshes.
 */
export function parseStlMesh(buffer: ArrayBuffer): ParsedPartMesh {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Check if binary STL: 80-byte header + uint32 triangle count + 50 bytes/triangle
  if (buffer.byteLength >= 84) {
    const triCount = view.getUint32(80, true);
    const expectedByteLen = 84 + triCount * 50;
    if (triCount > 0 && expectedByteLen === buffer.byteLength) {
      const positions = new Float32Array(triCount * 9);
      const normals = new Float32Array(triCount * 9);
      let offset = 84;
      for (let t = 0; t < triCount; t++) {
        const nx = view.getFloat32(offset, true);
        const ny = view.getFloat32(offset + 4, true);
        const nz = view.getFloat32(offset + 8, true);
        offset += 12;
        for (let v = 0; v < 3; v++) {
          const idx = t * 9 + v * 3;
          positions[idx] = view.getFloat32(offset, true);
          positions[idx + 1] = view.getFloat32(offset + 4, true);
          positions[idx + 2] = view.getFloat32(offset + 8, true);
          normals[idx] = nx;
          normals[idx + 1] = ny;
          normals[idx + 2] = nz;
          offset += 12;
        }
        offset += 2; // attribute byte count
      }
      const stats = computeBoundsAndVolume(positions);
      return {
        positions,
        normals,
        boundingBox: { min: stats.min, max: stats.max },
        partBounds: stats.partBounds,
        triangleCount: triCount,
        volumeCm3: stats.volumeCm3,
      };
    }
  }

  // Fallback: ASCII STL
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const posList: number[] = [];
  const normList: number[] = [];
  let curNorm: [number, number, number] = [0, 1, 0];

  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('facet normal')) {
      const p = line.split(/\s+/);
      curNorm = [Number(p[2]) || 0, Number(p[3]) || 0, Number(p[4]) || 1];
    } else if (line.startsWith('vertex')) {
      const p = line.split(/\s+/);
      posList.push(Number(p[1]) || 0, Number(p[2]) || 0, Number(p[3]) || 0);
      normList.push(curNorm[0], curNorm[1], curNorm[2]);
    }
  }

  const positions = new Float32Array(posList);
  const normals = new Float32Array(normList);
  const stats = computeBoundsAndVolume(positions);
  return {
    positions,
    normals,
    boundingBox: { min: stats.min, max: stats.max },
    partBounds: stats.partBounds,
    triangleCount: Math.floor(posList.length / 9),
    volumeCm3: stats.volumeCm3,
  };
}

/**
 * Parses Wavefront .OBJ 3D component meshes.
 */
export function parseObjMesh(text: string): ParsedPartMesh {
  const verts: [number, number, number][] = [];
  const posList: number[] = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('v ')) {
      const p = line.split(/\s+/);
      verts.push([Number(p[1]) || 0, Number(p[2]) || 0, Number(p[3]) || 0]);
    } else if (line.startsWith('f ')) {
      const tokens = line.slice(2).trim().split(/\s+/);
      const idxs = tokens.map((tok) => {
        const vi = parseInt(tok.split('/')[0], 10);
        return vi < 0 ? verts.length + vi : vi - 1;
      });
      for (let k = 1; k < idxs.length - 1; k++) {
        const a = verts[idxs[0]];
        const b = verts[idxs[k]];
        const c = verts[idxs[k + 1]];
        if (a && b && c) {
          posList.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        }
      }
    }
  }

  const positions = new Float32Array(posList);
  const normals = new Float32Array(posList.length);
  for (let i = 0; i < posList.length; i += 9) {
    const ux = positions[i + 3] - positions[i];
    const uy = positions[i + 4] - positions[i + 1];
    const uz = positions[i + 5] - positions[i + 2];
    const vx = positions[i + 6] - positions[i];
    const vy = positions[i + 7] - positions[i + 1];
    const vz = positions[i + 8] - positions[i + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    for (let k = 0; k < 3; k++) {
      normals[i + k * 3] = nx / len;
      normals[i + k * 3 + 1] = ny / len;
      normals[i + k * 3 + 2] = nz / len;
    }
  }

  const stats = computeBoundsAndVolume(positions);
  return {
    positions,
    normals,
    boundingBox: { min: stats.min, max: stats.max },
    partBounds: stats.partBounds,
    triangleCount: Math.floor(posList.length / 9),
    volumeCm3: stats.volumeCm3,
  };
}

/**
 * Extracts bounding dimensions from any ASCII ISO-10303-21 .STEP workpiece file
 * when WASM tessellation is skipped or as instant server fallback.
 */
export function parseStepPartBounds(stepText: string): {
  lengthX: number;
  widthY: number;
  heightZ: number;
  productName?: string;
} {
  const unitScale = /CONVERSION_BASED_UNIT\s*\(\s*'INCH'/i.test(stepText) ? 25.4 : 1.0;
  const prodMatch = stepText.match(/PRODUCT\s*\(\s*'([^']+)'/i);
  const productName = prodMatch ? prodMatch[1] : undefined;

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  const re = /CARTESIAN_POINT\s*\(\s*'[^']*'\s*,\s*\(\s*([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*\)\s*\)/g;
  let m: RegExpExecArray | null;
  let count = 0;
  while ((m = re.exec(stepText)) !== null) {
    const x = Number(m[1]) * unitScale;
    const y = Number(m[2]) * unitScale;
    const z = Number(m[3]) * unitScale;
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
      count++;
    }
  }

  if (count < 2) {
    return { lengthX: 120, widthY: 75, heightZ: 18, productName };
  }

  const spans = [
    Math.max(2, maxX - minX),
    Math.max(2, maxY - minY),
    Math.max(2, maxZ - minZ),
  ].sort((a, b) => b - a);

  return {
    lengthX: Number(spans[0].toFixed(2)),
    widthY: Number(spans[1].toFixed(2)),
    heightZ: Number(spans[2].toFixed(2)),
    productName,
  };
}

/**
 * Parses 2D AutoCAD .DXF tool drawing entities (LINE, LWPOLYLINE, CIRCLE, ARC)
 * for 2D tool vector visualization and automatic bounding dimension estimation.
 */
export function parseDxf2DTool(dxfText: string): {
  polylines: [number, number][][];
  estimatedDiameterMm: number;
  estimatedOalMm: number;
} {
  const rawLines = dxfText.split(/\r?\n/).map((s) => s.trim());
  const polylines: [number, number][][] = [];

  let i = 0;
  let inEntities = false;

  while (i < rawLines.length - 1) {
    const code = parseInt(rawLines[i], 10);
    const val = rawLines[i + 1];
    i += 2;

    if (code === 2 && val === 'ENTITIES') {
      inEntities = true;
      continue;
    }
    if (code === 0 && val === 'ENDSEC' && inEntities) {
      break;
    }
    if (!inEntities) continue;

    if (code === 0 && val === 'LINE') {
      let x1 = 0,
        y1 = 0,
        x2 = 0,
        y2 = 0;
      while (i < rawLines.length - 1) {
        const c = parseInt(rawLines[i], 10);
        if (c === 0) break;
        const v = Number(rawLines[i + 1]);
        if (c === 10) x1 = v;
        else if (c === 20) y1 = v;
        else if (c === 11) x2 = v;
        else if (c === 21) y2 = v;
        i += 2;
      }
      polylines.push([
        [x1, y1],
        [x2, y2],
      ]);
    } else if (code === 0 && val === 'LWPOLYLINE') {
      const pts: [number, number][] = [];
      let pendingX: number | null = null;
      let closed = false;
      while (i < rawLines.length - 1) {
        const c = parseInt(rawLines[i], 10);
        if (c === 0) break;
        const v = Number(rawLines[i + 1]);
        if (c === 70 && (v & 1) === 1) closed = true;
        else if (c === 10) pendingX = v;
        else if (c === 20 && pendingX !== null) {
          pts.push([pendingX, v]);
          pendingX = null;
        }
        i += 2;
      }
      if (closed && pts.length > 2) pts.push(pts[0]);
      if (pts.length >= 2) polylines.push(pts);
    } else if (code === 0 && val === 'CIRCLE') {
      let cx = 0,
        cy = 0,
        r = 1;
      while (i < rawLines.length - 1) {
        const c = parseInt(rawLines[i], 10);
        if (c === 0) break;
        const v = Number(rawLines[i + 1]);
        if (c === 10) cx = v;
        else if (c === 20) cy = v;
        else if (c === 40) r = v;
        i += 2;
      }
      const circ: [number, number][] = [];
      for (let s = 0; s <= 24; s++) {
        const a = (s / 24) * Math.PI * 2;
        circ.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      polylines.push(circ);
    } else if (code === 0 && val === 'ARC') {
      let cx = 0,
        cy = 0,
        r = 1,
        a0 = 0,
        a1 = 90;
      while (i < rawLines.length - 1) {
        const c = parseInt(rawLines[i], 10);
        if (c === 0) break;
        const v = Number(rawLines[i + 1]);
        if (c === 10) cx = v;
        else if (c === 20) cy = v;
        else if (c === 40) r = v;
        else if (c === 50) a0 = v;
        else if (c === 51) a1 = v;
        i += 2;
      }
      let span = a1 - a0;
      if (span <= 0) span += 360;
      const arc: [number, number][] = [];
      for (let s = 0; s <= 12; s++) {
        const rad = ((a0 + (s / 12) * span) * Math.PI) / 180;
        arc.push([cx + r * Math.cos(rad), cy + r * Math.sin(rad)]);
      }
      polylines.push(arc);
    }
  }

  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const pl of polylines) {
    for (const [x, y] of pl) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  if (!Number.isFinite(minX)) {
    return { polylines: [], estimatedDiameterMm: 10, estimatedOalMm: 65 };
  }

  const dx = Math.max(1, maxX - minX);
  const dy = Math.max(1, maxY - minY);
  const estimatedOalMm = Number(Math.max(dx, dy).toFixed(2));
  const estimatedDiameterMm = Number(Math.min(dx, dy).toFixed(2));

  return {
    polylines,
    estimatedDiameterMm,
    estimatedOalMm,
  };
}

/**
 * Analyzes a parsed 3D CAD component mesh (from .STEP / .STL / .OBJ) to detect
 * horizontal planar Z-terraces (top datum face + internal pocket floors) and outer contour.
 */
export function recognizeFeaturesFromPartMesh(
  mesh: ParsedPartMesh
): DetectedCadFeature[] {
  const { partBounds, boundingBox, positions, indices } = mesh;
  const features: DetectedCadFeature[] = [];

  // Always include top face & outer contour
  features.push({
    type: 'top_face',
    zLevelMm: 0,
    xCenterMm: 0,
    yCenterMm: 0,
    widthMm: partBounds.lengthX,
    lengthMm: partBounds.widthY,
  });

  // Scan upward-facing horizontal triangles along the shortest (thickness) axis
  const spans = [
    { idx: 0, len: boundingBox.max[0] - boundingBox.min[0] },
    { idx: 1, len: boundingBox.max[1] - boundingBox.min[1] },
    { idx: 2, len: boundingBox.max[2] - boundingBox.min[2] },
  ].sort((a, b) => a.len - b.len);

  const zAxis = spans[0].idx; // shortest span = thickness Z
  const xAxis = spans[2].idx; // longest span = length X
  const yAxis = spans[1].idx; // mid span = width Y
  const zTopRaw = boundingBox.max[zAxis];
  const zHeight = Math.max(1, spans[0].len);
  const cxRaw = (boundingBox.min[xAxis] + boundingBox.max[xAxis]) / 2;
  const cyRaw = (boundingBox.min[yAxis] + boundingBox.max[yAxis]) / 2;

  const terraceBuckets = new Map<
    number,
    { areaSum: number; minX: number; maxX: number; minY: number; maxY: number }
  >();

  const triCount = indices
    ? Math.floor(indices.length / 3)
    : Math.floor(positions.length / 9);

  for (let t = 0; t < triCount; t++) {
    const i0 = indices ? indices[t * 3] * 3 : t * 9;
    const i1 = indices ? indices[t * 3 + 1] * 3 : t * 9 + 3;
    const i2 = indices ? indices[t * 3 + 2] * 3 : t * 9 + 6;

    const p0 = [positions[i0], positions[i0 + 1], positions[i0 + 2]];
    const p1 = [positions[i1], positions[i1 + 1], positions[i1 + 2]];
    const p2 = [positions[i2], positions[i2 + 1], positions[i2 + 2]];

    const ux = p1[0] - p0[0],
      uy = p1[1] - p0[1],
      uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0],
      vy = p2[1] - p0[1],
      vz = p2[2] - p0[2];
    const cr = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const area2 = Math.hypot(cr[0], cr[1], cr[2]);
    if (area2 < 1e-3) continue;

    const nz = Math.abs(cr[zAxis]) / area2;
    if (nz > 0.94) {
      const zAvg = (p0[zAxis] + p1[zAxis] + p2[zAxis]) / 3;
      const depthFromTop = zTopRaw - zAvg;
      if (depthFromTop > 0.8 && depthFromTop < zHeight - 0.8) {
        const key = Math.round(depthFromTop * 2) / 2; // 0.5 mm buckets
        const prev = terraceBuckets.get(key) ?? {
          areaSum: 0,
          minX: Infinity,
          maxX: -Infinity,
          minY: Infinity,
          maxY: -Infinity,
        };
        prev.areaSum += area2 * 0.5;
        for (const p of [p0, p1, p2]) {
          const rx = p[xAxis] - cxRaw;
          const ry = p[yAxis] - cyRaw;
          if (rx < prev.minX) prev.minX = rx;
          if (rx > prev.maxX) prev.maxX = rx;
          if (ry < prev.minY) prev.minY = ry;
          if (ry > prev.maxY) prev.maxY = ry;
        }
        terraceBuckets.set(key, prev);
      }
    }
  }

  const topTerraces = Array.from(terraceBuckets.entries())
    .filter(([, b]) => b.areaSum > 25)
    .sort((a, b) => b[1].areaSum - a[1].areaSum)
    .slice(0, 3);

  for (const [depth, b] of topTerraces) {
    features.push({
      type: 'pocket_floor',
      zLevelMm: -Number(depth.toFixed(2)),
      xCenterMm: Number(((b.minX + b.maxX) / 2).toFixed(1)),
      yCenterMm: Number(((b.minY + b.maxY) / 2).toFixed(1)),
      widthMm: Number(Math.max(8, b.maxX - b.minX).toFixed(1)),
      lengthMm: Number(Math.max(8, b.maxY - b.minY).toFixed(1)),
    });
  }

  features.push({
    type: 'outer_contour',
    zLevelMm: -Number(partBounds.heightZ.toFixed(2)),
    xCenterMm: 0,
    yCenterMm: 0,
    widthMm: partBounds.lengthX,
    lengthMm: partBounds.widthY,
  });

  return features;
}
