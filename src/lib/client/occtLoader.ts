'use client';

import { extractProfileFromVertices, MeshProfileBin } from '@/lib/cam/stepParser';

export interface OcctParsedMesh {
  positions: Float32Array;
  normals?: Float32Array;
  indices?: Uint32Array;
  bins: MeshProfileBin[];
  axis: 'X' | 'Y' | 'Z';
  boundingBox: {
    min: [number, number, number];
    max: [number, number, number];
  };
}

interface OcctModule {
  ReadStepFile: (
    buffer: Uint8Array,
    params: null
  ) => {
    success: boolean;
    meshes: Array<{
      attributes: {
        position: { array: number[] | Float32Array };
        normal?: { array: number[] | Float32Array };
      };
      index?: { array: number[] | Uint32Array };
    }>;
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

      const initFn = (fn: (cfg?: { locateFile?: (p: string) => string }) => Promise<OcctModule>) => {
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
 * Attempts to tessellate an uploaded .step/.stp ArrayBuffer in the browser using OpenCASCADE WASM.
 * Returns null gracefully if WASM cannot parse or if the STEP file is a lightweight surface/curve export,
 * allowing the pure-TS server STEP parser to handle it seamlessly.
 */
export async function parseStepBufferWithOcct(
  buffer: ArrayBuffer
): Promise<OcctParsedMesh | null> {
  try {
    const occt = await loadOcct();
    if (!occt) return null;

    const result = occt.ReadStepFile(new Uint8Array(buffer), null);
    if (!result || !result.success || !result.meshes || result.meshes.length === 0) {
      return null;
    }

    // Merge all meshes into a single Float32Array for profile & Three.js rendering
    let totalFloats = 0;
    let totalIndices = 0;
    for (const m of result.meshes) {
      totalFloats += m.attributes.position.array.length;
      if (m.index) totalIndices += m.index.array.length;
    }
    if (totalFloats === 0) return null;

    const positions = new Float32Array(totalFloats);
    const normals = new Float32Array(totalFloats);
    const indices = totalIndices > 0 ? new Uint32Array(totalIndices) : undefined;

    let vOffset = 0;
    let iOffset = 0;
    let vertexBase = 0;

    for (const m of result.meshes) {
      const posArr = m.attributes.position.array;
      positions.set(posArr, vOffset);
      if (m.attributes.normal?.array && m.attributes.normal.array.length === posArr.length) {
        normals.set(m.attributes.normal.array, vOffset);
      }
      if (indices && m.index?.array) {
        for (let k = 0; k < m.index.array.length; k++) {
          indices[iOffset + k] = m.index.array[k] + vertexBase;
        }
        iOffset += m.index.array.length;
      }
      vOffset += posArr.length;
      vertexBase += posArr.length / 3;
    }

    const extracted = extractProfileFromVertices(positions, 64);
    if (extracted.bins.length === 0) return null;

    return {
      positions,
      normals,
      indices,
      bins: extracted.bins,
      axis: extracted.axis,
      boundingBox: extracted.boundingBox,
    };
  } catch {
    return null;
  }
}
