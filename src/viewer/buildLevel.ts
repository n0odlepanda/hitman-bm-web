import * as THREE from "three";
import type { LevelGeometry } from "../formats/level.ts";
import type { PrmPart, PrmPrimitive } from "../formats/prm.ts";
import { LEFT_TO_RIGHT_HANDED, isHelperMaterial, placements, type MatrixConvention } from "../formats/scene.ts";
import { STATIC_GEOMETRY_TYPES } from "../formats/types.ts";
import { makeMaterial } from "./materials.ts";
import type { TextureCache } from "./textures.ts";

export interface BuildOptions {
  /** "textured": MAT/TEX materials; "random": one colour per primitive; "grey": flat grey. */
  colors: "textured" | "random" | "grey";
  highestLodOnly: boolean;
  /** Skip menus/HUD, templates and the 2D map. */
  levelOnly: boolean;
  /** Only ZSTDOBJ/ZLNKOBJ/ZIKLNKOBJ: hides bounds, light volumes, helpers, characters, particles. */
  staticOnly: boolean;
  convention?: MatrixConvention;
  /** Required for "textured". */
  textures?: TextureCache;
}

export interface BuiltLevel {
  object: THREE.Object3D;
  placed: number;
  primitives: number;
  triangles: number;
  materials: number;
  bounds: THREE.Box3;
  /** Dense part of the level, used to place the start camera. */
  focus: THREE.Box3;
}

interface PartInstance {
  part: PrmPart;
  matrix: THREE.Matrix4;
  color: THREE.Color;
}

const colorFor = (id: number, mode: BuildOptions["colors"], c: THREE.Color) =>
  mode === "random" ? c.setHSL((Math.imul(id, 2654435761) >>> 0) / 2 ** 32, 0.45, 0.55) : c.setRGB(0.72, 0.72, 0.72);

/** Merge part instances into one indexed BufferGeometry (positions, uvs, vertex colours). */
function merge(items: PartInstance[], withColors: boolean): THREE.BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const it of items) {
    vCount += it.part.vertexCount;
    iCount += it.part.indices.length;
  }
  const positions = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const colors = withColors ? new Float32Array(vCount * 3) : null;
  const indices = new Uint32Array(iCount);
  const v = new THREE.Vector3();
  let vBase = 0;
  let iBase = 0;
  for (const { part, matrix, color } of items) {
    const n = part.vertexCount;
    for (let i = 0; i < n; i++) {
      v.fromArray(part.positions, i * 3).applyMatrix4(matrix);
      v.toArray(positions, (vBase + i) * 3);
      if (colors) {
        colors[(vBase + i) * 3] = color.r;
        colors[(vBase + i) * 3 + 1] = color.g;
        colors[(vBase + i) * 3 + 2] = color.b;
      }
    }
    if (part.uvs) uvs.set(part.uvs, vBase * 2);
    // Indices as stored: the left-to-right-handed mirror in every matrix makes them counter-clockwise.
    for (let i = 0; i < part.indices.length; i++) indices[iBase + i] = part.indices[i]! + vBase;
    vBase += n;
    iBase += part.indices.length;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  if (colors) geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Group part instances by MAT material and build one mesh per material (or one flat-colour mesh). */
function buildMeshes(
  level: LevelGeometry,
  instances: { prim: PrmPrimitive; matrix: THREE.Matrix4; color: THREE.Color }[],
  opts: Pick<BuildOptions, "colors" | "highestLodOnly" | "textures">,
): { root: THREE.Group; materials: number } {
  const root = new THREE.Group();
  const buckets = new Map<number, PartInstance[]>();
  for (const { prim, matrix, color } of instances) {
    for (const mesh of prim.meshes) {
      if (opts.highestLodOnly && (mesh.lodMask & 1) === 0) continue;
      // Engine helpers (collision, bounds) and UI (in-game map) are not drawn in game.
      const mm = level.mat.get(mesh.material);
      const diffuse = mm?.textures.mapDiffuse;
      if (mm && isHelperMaterial(mm.name, diffuse?.id ? (level.tex.info(diffuse.id)?.name ?? "") : "")) continue;
      const key = opts.colors === "textured" ? mesh.material : -1;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = []));
      for (const part of mesh.parts) b.push({ part, matrix, color });
    }
  }
  for (const [key, items] of buckets) {
    if (!items.length) continue;
    const textured = opts.colors === "textured";
    const mat = textured ? level.mat.get(key) : null;
    const material = textured
      ? makeMaterial(mat, opts.textures ?? null)
      : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(merge(items, !textured), material);
    mesh.name = textured ? `mat ${key}: ${material.name}` : "flat";
    root.add(mesh);
  }
  root.updateMatrixWorld(true);
  return { root, materials: buckets.size };
}

/** The whole level: every GMS entity with a primitive, placed with its composed PRP transform. */
export function buildLevel(level: LevelGeometry, opts: BuildOptions): BuiltLevel {
  const prims = new Map<number, PrmPrimitive>();
  const prim = (id: number) => {
    let p = prims.get(id);
    if (!p) prims.set(id, (p = level.prm.primitive(id)));
    return p;
  };
  const instances = placements(level.entities, level.prp, {
    levelOnly: opts.levelOnly,
    ...(opts.staticOnly ? { types: STATIC_GEOMETRY_TYPES } : {}),
    ...(opts.convention ? { convention: opts.convention } : {}),
  })
    .filter((p) => level.prm.isPrimitive(p.primitive))
    .map((p) => {
      const matrix = new THREE.Matrix4().fromArray(p.world);
      return { prim: prim(p.primitive), matrix, color: colorFor(p.primitive, opts.colors, new THREE.Color()), origin: new THREE.Vector3().setFromMatrixPosition(matrix) };
    });

  const { root, materials } = buildMeshes(level, instances, opts);
  let triangles = 0;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) triangles += (o.geometry.index?.count ?? 0) / 3;
  });
  return {
    object: root,
    placed: instances.length,
    primitives: prims.size,
    triangles,
    materials,
    bounds: new THREE.Box3().setFromObject(root),
    // Focus on where most objects are placed (the full bounds include the huge sky dome).
    focus: denseBounds(instances.map((it) => it.origin)),
  };
}

/** One primitive on its own, at the origin (object browser). */
export function buildPrimitive(level: LevelGeometry, id: number, opts: Pick<BuildOptions, "colors" | "highestLodOnly" | "textures">): BuiltLevel {
  const p = level.prm.primitive(id);
  const matrix = new THREE.Matrix4().fromArray(LEFT_TO_RIGHT_HANDED);
  // In flat-colour mode: one colour per mesh so the parts of one primitive can be told apart.
  const instances =
    opts.colors === "textured"
      ? [{ prim: p, matrix, color: new THREE.Color(1, 1, 1) }]
      : p.meshes.map((m, k) => ({
          prim: { ...p, meshes: [m] },
          matrix,
          color: opts.colors === "random" ? new THREE.Color().setHSL((k * 0.137) % 1, 0.5, 0.55) : new THREE.Color(0.72, 0.72, 0.72),
        }));
  const { root, materials } = buildMeshes(level, instances, opts);
  let triangles = 0;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) triangles += (o.geometry.index?.count ?? 0) / 3;
  });
  const bounds = new THREE.Box3().setFromObject(root);
  return { object: root, placed: 1, primitives: 1, triangles, materials, bounds, focus: bounds };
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
