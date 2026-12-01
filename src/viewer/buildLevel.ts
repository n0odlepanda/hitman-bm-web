import * as THREE from "three";
import { referencedPrimitives, type LevelGeometry } from "../formats/level.ts";
import { flattenPrimitive } from "../formats/mesh.ts";

export interface BuildOptions {
  /** "random": one colour per primitive; "grey": flat grey. */
  colors: "random" | "grey";
  highestLodOnly: boolean;
}

export interface BuiltLevel {
  object: THREE.Object3D;
  primitives: number;
  triangles: number;
  bounds: THREE.Box3;
  /** Dense part of the level, used to place the start camera. */
  focus: THREE.Box3;
}

/**
 * Untextured level: every GMS-referenced primitive once, at its stored coordinates
 * (static level geometry appears to be stored in world space; per-entity transforms
 * from PRP come in step 4). Everything is merged into one geometry with vertex colours.
 */
export function buildLevel(level: LevelGeometry, opts: BuildOptions): BuiltLevel {
  const flats = referencedPrimitives(level)
    .map((id) => ({ id, ...flattenPrimitive(level.prm.primitive(id), { highestLodOnly: opts.highestLodOnly }) }))
    .filter((f) => f.indices.length > 0);

  let vCount = 0;
  let iCount = 0;
  for (const f of flats) {
    vCount += f.positions.length / 3;
    iCount += f.indices.length;
  }
  const positions = new Float32Array(vCount * 3);
  const colors = new Float32Array(vCount * 3);
  const indices = new Uint32Array(iCount);
  const color = new THREE.Color();
  let vBase = 0;
  let iBase = 0;
  for (const f of flats) {
    const n = f.positions.length / 3;
    positions.set(f.positions, vBase * 3);
    if (opts.colors === "random") {
      const h = (Math.imul(f.id, 2654435761) >>> 0) / 2 ** 32;
      color.setHSL(h, 0.45, 0.55);
    } else color.setRGB(0.72, 0.72, 0.72);
    for (let i = 0; i < n; i++) colors.set([color.r, color.g, color.b], (vBase + i) * 3);
    for (let i = 0; i < f.indices.length; i++) indices[iBase + i] = f.indices[i]! + vBase;
    vBase += n;
    iBase += f.indices.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox();

  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  // Glacier is Z-up; three.js is Y-up.
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;
  root.add(mesh);
  root.updateMatrixWorld(true);
  return {
    object: root,
    primitives: flats.length,
    triangles: iCount / 3,
    bounds: new THREE.Box3().setFromObject(root),
    focus: denseBounds(flats.map((f) => f.positions)).applyMatrix4(root.matrixWorld),
  };
}

/**
 * Bounds of the "playable" part: 10th–90th percentile of primitive centres per axis.
 * The full bounds are dominated by huge backdrop geometry (sky, distant city).
 */
function denseBounds(all: Float32Array[]): THREE.Box3 {
  const centres: number[][] = [[], [], []];
  for (const p of all) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i++) {
      const a = i % 3;
      if (p[i]! < min[a]!) min[a] = p[i]!;
      if (p[i]! > max[a]!) max[a] = p[i]!;
    }
    for (let a = 0; a < 3; a++) centres[a]!.push((min[a]! + max[a]!) / 2);
  }
  const pct = (xs: number[], q: number) => xs.sort((x, y) => x - y)[Math.floor((xs.length - 1) * q)] ?? 0;
  return new THREE.Box3(
    new THREE.Vector3(pct(centres[0]!, 0.1), pct(centres[1]!, 0.1), pct(centres[2]!, 0.1)),
    new THREE.Vector3(pct(centres[0]!, 0.9), pct(centres[1]!, 0.9), pct(centres[2]!, 0.9)),
  );
}
