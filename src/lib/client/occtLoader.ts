'use client';

import { extractProfileFromVertices, MeshProfileBin } from '@/lib/cam/stepParser';

export interface OcctSubMesh {
  name?: string;
  color?: [number, number, number]; // RGB 0..1 from STEP STYLED_ITEM / COLOUR_RGB
  positions: Float32Array;
  normals?: Float32Array;
  indices?: Uint32Array;
}

export interface OcctParsedMesh {
  positions: Float32Array;
  normals?: Float32Array;
  indices?: Uint32Array;
  subMeshes?: OcctSubMesh[];
  bins: MeshProfileBin[];
  axis: 'X' | 'Y' | 'Z';
  boundingBox: {
    min: [number, number, number];
    max: [number, number, number];
  };
}

interface OcctRawMesh {
  name?: string;
  color?: [number, number, number];
  attributes: {
    position: { array: number[] | Float32Array };
    normal?: { array: number[] | Float32Array };
  };
  index?: { array: number[] | Uint32Array };
}

interface OcctModule {
  ReadStepFile: (
    buffer: Uint8Array,
    params: {
      linearUnit?: string;
      linearDeflectionType?: string;
      linearDeflection?: number;
      angularDeflection?: number;
    } | null
  ) => {
    success: boolean;
    meshes: OcctRawMesh[];
  };
}

let occtPromise: Promise<OcctModule | null> | null = null;

async function loadOcct(): Promise<OcctModule | null> {
  if (typeof window === 'undefined') return null;
  if (occtPromise) return occtPromise;

  occtPromise = new Promise<OcctModule | null>((resolve) => {
    try {
      const existing = (window as unknown as Record<string, unknown>).occtimportjs as
        | ((cfg?: { locateFile?: (p: string) => string }) => Promise<OcctModule>)
        | undefined;

      const initFn = (
        fn: (cfg?: { locateFile?: (p: string) => string }) => Promise<OcctModule>
      ) => {
        fn({
          locateFile: (path: string) => {
            if (path.endsWith('.wasm')) return '/wasm/occt-import-js.wasm';
            return `/wasm/${path}`;
          },
        })
          .then((mod) => resolve(mod))
          .catch(() => resolve(null));
      };

      if (typeof existing === 'function') {
        initFn(existing);
        return;
      }

      const script = document.createElement('script');
      script.src = '/wasm/occt-import-js.js';
      script.async = true;
      script.onload = () => {
        const fn = (window as unknown as Record<string, unknown>).occtimportjs as
          | ((cfg?: { locateFile?: (p: string) => string }) => Promise<OcctModule>)
          | undefined;
        if (typeof fn === 'function') {
          initFn(fn);
        } else {
          resolve(null);
        }
      };
      script.onerror = () => resolve(null);
      document.head.appendChild(script);
    } catch {
      resolve(null);
    }
  });

  return occtPromise;
}

/**
 * Tessellates an uploaded .STEP / .STP B-Rep file in the browser using OpenCASCADE WASM
 * with fine angular/linear deflection so curved fillets, bores, and helical flutes look crisp,
 * preserving per-body/per-face RGB colors from the STEP file.
 */
export async function parseStepBufferWithOcct(
  buffer: ArrayBuffer
): Promise<OcctParsedMesh | null> {
  try {
    const occt = await loadOcct();
    if (!occt) return null;

    const result = occt.ReadStepFile(new Uint8Array(buffer), {
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      linearDeflection: 0.0015,
      angularDeflection: 0.25,
    });
    if (!result || !result.success || !result.meshes || result.meshes.length === 0) {
      return null;
    }

    let totalFloats = 0;
    let totalIndices = 0;
    const subMeshes: OcctSubMesh[] = [];

    for (const m of result.meshes) {
      const posLen = m.attributes.position.array.length;
      if (posLen === 0) continue;
      totalFloats += posLen;
      if (m.index) totalIndices += m.index.array.length;

      const subPos =
        m.attributes.position.array instanceof Float32Array
          ? m.attributes.position.array
          : new Float32Array(m.attributes.position.array);
      const subNorm = m.attributes.normal?.array
        ? m.attributes.normal.array instanceof Float32Array
          ? m.attributes.normal.array
          : new Float32Array(m.attributes.normal.array)
        : undefined;
      const subIdx = m.index?.array
        ? m.index.array instanceof Uint32Array
          ? m.index.array
          : new Uint32Array(m.index.array)
        : undefined;

      subMeshes.push({
        name: m.name,
        color: m.color,
        positions: subPos,
        normals: subNorm,
        indices: subIdx,
      });
    }

    if (totalFloats === 0) return null;

    const positions = new Float32Array(totalFloats);
    const normals = new Float32Array(totalFloats);
    const indices = totalIndices > 0 ? new Uint32Array(totalIndices) : undefined;

    let vOffset = 0;
    let iOffset = 0;
    let vertexBase = 0;

    for (const sm of subMeshes) {
      positions.set(sm.positions, vOffset);
      if (sm.normals && sm.normals.length === sm.positions.length) {
        normals.set(sm.normals, vOffset);
      }
      if (indices && sm.indices) {
        for (let k = 0; k < sm.indices.length; k++) {
          indices[iOffset + k] = sm.indices[k] + vertexBase;
        }
        iOffset += sm.indices.length;
      }
      vOffset += sm.positions.length;
      vertexBase += sm.positions.length / 3;
    }

    const extracted = extractProfileFromVertices(positions, 64);
    if (extracted.bins.length === 0) return null;

    return {
      positions,
      normals,
      indices,
      subMeshes,
      bins: extracted.bins,
      axis: extracted.axis,
      boundingBox: extracted.boundingBox,
    };
  } catch {
    return null;
  }
}
