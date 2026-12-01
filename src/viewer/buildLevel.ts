import * as THREE from "three";
import type { LevelGeometry } from "../formats/level.ts";
import { flattenPrimitive, type FlatMesh } from "../formats/mesh.ts";
import { placements, type MatrixConvention } from "../formats/scene.ts";
import { STATIC_GEOMETRY_TYPES } from "../formats/types.ts";

export interface BuildOptions {
  /** "random": one colour per primitive; "grey": flat grey. */
  colors: "random" | "grey";
  highestLodOnly: boolean;
  /** Skip menus/HUD, templates and the 2D map. */
  levelOnly: boolean;
  /** Only ZSTDOBJ/ZLNKOBJ/ZIKLNKOBJ: hides bounds, light volumes, helpers, characters, particles. */
  staticOnly: boolean;
  convention?: MatrixConvention;
}

export interface BuiltLevel {
  object: THREE.Object3D;
  placed: number;
  primitives: number;
  triangles: number;
  bounds: THREE.Box3;
  /** Dense part of the level, used to place the start camera. */
  focus: THREE.Box3;
}

const colorFor = (id: number, mode: BuildOptions["colors"], c: THREE.Color) =>
  mode === "random" ? c.setHSL((Math.imul(id, 2654435761) >>> 0) / 2 ** 32, 0.45, 0.55) : c.setRGB(0.72, 0.72, 0.72);

/** Merge many (mesh, matrix, colour) instances into one indexed BufferGeometry. */
function merge(items: { mesh: FlatMesh; matrix?: THREE.Matrix4; color: THREE.Color }[]): THREE.BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const it of items) {
    vCount += it.mesh.positions.length / 3;
    iCount += it.mesh.indices.length;
  }
  const positions = new Float32Array(vCount * 3);
  const colors = new Float32Array(vCount * 3);
  const indices = new Uint32Array(iCount);
  const v = new THREE.Vector3();
  let vBase = 0;
  let iBase = 0;
  for (const { mesh, matrix, color } of items) {
    const n = mesh.positions.length / 3;
    for (let i = 0; i < n; i++) {
      v.fromArray(mesh.positions, i * 3);
      if (matrix) v.applyMatrix4(matrix);
      v.toArray(positions, (vBase + i) * 3);
      colors[(vBase + i) * 3] = color.r;
      colors[(vBase + i) * 3 + 1] = color.g;
      colors[(vBase + i) * 3 + 2] = color.b;
    }
    for (let i = 0; i < mesh.indices.length; i++) indices[iBase + i] = mesh.indices[i]! + vBase;
    vBase += n;
    iBase += mesh.indices.length;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

/** Root group: the file data is not Y-up (see FORMATS.md); one fixed rotation for the whole scene. */
function wrap(geo: THREE.BufferGeometry, upAxis: "y" | "z"): THREE.Group {
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const root = new THREE.Group();
  if (upAxis === "z") root.rotation.x = -Math.PI / 2;
  root.add(mesh);
  root.updateMatrixWorld(true);
  return root;
}

/** The whole level: every GMS entity with a primitive, placed with its composed PRP transform. */
export function buildLevel(level: LevelGeometry, opts: BuildOptions): BuiltLevel {
  const cache = new Map<number, FlatMesh>();
  const flat = (id: number) => {
    let f = cache.get(id);
    if (!f) cache.set(id, (f = flattenPrimitive(level.prm.primitive(id), { highestLodOnly: opts.highestLodOnly })));
    return f;
  };
  const items = placements(level.entities, level.prp, {
    levelOnly: opts.levelOnly,
    ...(opts.staticOnly ? { types: STATIC_GEOMETRY_TYPES } : {}),
    ...(opts.convention ? { convention: opts.convention } : {}),
  })
    .filter((p) => level.prm.isPrimitive(p.primitive))
    .map((p) => ({
      mesh: flat(p.primitive),
      matrix: new THREE.Matrix4().fromArray(p.world),
      color: colorFor(p.primitive, opts.colors, new THREE.Color()),
      origin: new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(p.world)),
    }))
    .filter((it) => it.mesh.indices.length > 0);

  const root = wrap(merge(items), "y");
  // Focus on where most objects are placed (the full bounds include the huge sky dome).
  const focus = denseBounds(items.map((it) => it.origin)).applyMatrix4(root.matrixWorld);
  return {
    object: root,
    placed: items.length,
    primitives: cache.size,
    triangles: items.reduce((s, it) => s + it.mesh.indices.length / 3, 0),
    bounds: new THREE.Box3().setFromObject(root),
    focus,
  };
}

/** One primitive on its own, at the origin (object browser). */
export function buildPrimitive(level: LevelGeometry, id: number, opts: Pick<BuildOptions, "colors" | "highestLodOnly">): BuiltLevel {
  const p = level.prm.primitive(id);
  const meshes = p.meshes.filter((m) => !opts.highestLodOnly || (m.lodMask & 1) !== 0);
  // Colour per mesh so the parts of one primitive can be told apart.
  const items = meshes.map((m, k) => ({
    mesh: flattenPrimitive({ ...p, meshes: [m] }),
    color: opts.colors === "random" ? new THREE.Color().setHSL((k * 0.137) % 1, 0.5, 0.55) : new THREE.Color(0.72, 0.72, 0.72),
  }));
  const root = wrap(merge(items), "y");
  const bounds = new THREE.Box3().setFromObject(root);
  return { object: root, placed: 1, primitives: 1, triangles: items.reduce((s, it) => s + it.mesh.indices.length / 3, 0), bounds, focus: bounds };
}

/** 10th–90th percentile box of a set of points. */
function denseBounds(points: THREE.Vector3[]): THREE.Box3 {
  const pct = (xs: number[], q: number) => xs.sort((a, b) => a - b)[Math.floor((xs.length - 1) * q)] ?? 0;
  const axis = (k: "x" | "y" | "z") => points.map((p) => p[k]);
  const [xs, ys, zs] = [axis("x"), axis("y"), axis("z")];
  return new THREE.Box3(
    new THREE.Vector3(pct(xs, 0.1), pct(ys, 0.1), pct(zs, 0.1)),
    new THREE.Vector3(pct(xs, 0.9), pct(ys, 0.9), pct(zs, 0.9)),
  );
}
