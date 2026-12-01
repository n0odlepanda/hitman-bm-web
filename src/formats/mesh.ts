/**
 * Flatten a decoded primitive into one position/index buffer (all meshes, all parts).
 * Shared by the viewer and the CLI glTF export.
 */
import type { PrmPrimitive } from "./prm.ts";

export interface FlatMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

/** `lodMask` filter: keep meshes whose mask has bit 0 set (hypothesis: highest LOD). */
export function flattenPrimitive(p: PrmPrimitive, opts: { highestLodOnly?: boolean } = {}): FlatMesh {
  const parts = p.meshes
    .filter((m) => !opts.highestLodOnly || (m.lodMask & 1) !== 0)
    .flatMap((m) => m.parts);
  let vCount = 0;
  let iCount = 0;
  for (const part of parts) {
    vCount += part.vertexCount;
    iCount += part.indices.length;
  }
  const positions = new Float32Array(vCount * 3);
  const indices = new Uint32Array(iCount);
  let vBase = 0;
  let iBase = 0;
  for (const part of parts) {
    positions.set(part.positions, vBase * 3);
    for (let i = 0; i < part.indices.length; i++) indices[iBase + i] = part.indices[i]! + vBase;
    vBase += part.vertexCount;
    iBase += part.indices.length;
  }
  return { positions, indices };
}
