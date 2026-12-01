/**
 * Minimal glTF 2.0 binary (GLB) writer for debugging geometry in an external viewer.
 * One node per mesh: POSITION + uint32 indices, optional flat colour per mesh.
 */
export interface GlbMesh {
  name: string;
  positions: Float32Array;
  indices: Uint32Array;
  color?: [number, number, number];
}

export function writeGlb(meshes: GlbMesh[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const push = (arr: Float32Array | Uint32Array) => {
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const offset = byteLength;
    chunks.push(bytes);
    byteLength += bytes.byteLength; // both 4-byte types: stays aligned
    return offset;
  };
  const gltf: {
    asset: object;
    scene: number;
    scenes: object[];
    nodes: object[];
    meshes: object[];
    materials: object[];
    accessors: object[];
    bufferViews: object[];
    buffers: object[];
  } = {
    asset: { version: "2.0", generator: "hitman-bm-web" },
    scene: 0,
    scenes: [{ nodes: meshes.map((_, i) => i) }],
    nodes: [],
    meshes: [],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };
  meshes.forEach((m, i) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < m.positions.length; k++) {
      const a = k % 3;
      min[a] = Math.min(min[a]!, m.positions[k]!);
      max[a] = Math.max(max[a]!, m.positions[k]!);
    }
    const pv = gltf.bufferViews.push({ buffer: 0, byteOffset: push(m.positions), byteLength: m.positions.byteLength, target: 34962 }) - 1;
    const iv = gltf.bufferViews.push({ buffer: 0, byteOffset: push(m.indices), byteLength: m.indices.byteLength, target: 34963 }) - 1;
    const pa = gltf.accessors.push({ bufferView: pv, componentType: 5126, count: m.positions.length / 3, type: "VEC3", min, max }) - 1;
    const ia = gltf.accessors.push({ bufferView: iv, componentType: 5125, count: m.indices.length, type: "SCALAR" }) - 1;
    const mat = gltf.materials.push({ pbrMetallicRoughness: { baseColorFactor: [...(m.color ?? [0.7, 0.7, 0.7]), 1], metallicFactor: 0 }, doubleSided: true }) - 1;
    gltf.meshes.push({ name: m.name, primitives: [{ attributes: { POSITION: pa }, indices: ia, material: mat }] });
    gltf.nodes.push({ name: m.name, mesh: i });
  });
  gltf.buffers.push({ byteLength });

  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonLen = Math.ceil(json.byteLength / 4) * 4;
  const total = 12 + 8 + jsonLen + 8 + byteLength;
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true); // "glTF"
  v.setUint32(4, 2, true);
  v.setUint32(8, total, true);
  v.setUint32(12, jsonLen, true);
  v.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(json, 20);
  out.fill(0x20, 20 + json.byteLength, 20 + jsonLen);
  let p = 20 + jsonLen;
  v.setUint32(p, byteLength, true);
  v.setUint32(p + 4, 0x004e4942, true); // "BIN\0"
  p += 8;
  for (const c of chunks) {
    out.set(c, p);
    p += c.byteLength;
  }
  return out;
}
