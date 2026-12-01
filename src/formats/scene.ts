/**
 * Scene placement: compose PRP transforms along the object tree into world matrices.
 * See docs/FORMATS.md §6 ("Transforms").
 *
 * Verified on M00: positions are local to the parent object, and every stored 3x3 matrix
 * has determinant -1, with "no rotation" stored as [0,0,1, 0,1,0, 1,0,0] (X and Z swapped).
 * So the stored 9 floats are a rotation with two axes swapped. `MatrixConvention` selects
 * how we turn them into a proper rotation; see DEFAULT_CONVENTION for how it was chosen.
 */
import type { GmsEntity } from "./gms.ts";
import type { PrpFile } from "./prp.ts";

/** Column-major 4x4 (same layout as three.js Matrix4.elements / glTF). */
export type Mat4 = Float32Array;

export type MatrixConvention = "swapCols" | "swapRows" | "swapColsT" | "swapRowsT";
/**
 * Chosen on M00 by counting vertex positions shared between different placed objects
 * (modular walls/floors meet exactly when rotations are right): swapCols 27696,
 * swapColsT 26846, swapRowsT 19930, swapRows 19821. All four give proper rotations
 * (det +1) and put the local Y axis of 3423 objects on world +Y (the world is Y-up).
 */
export const DEFAULT_CONVENTION: MatrixConvention = "swapCols";

/** Build a local 4x4 from stored matrix + position. */
export function localMatrix(m9: Float32Array, pos: readonly number[], conv: MatrixConvention): Mat4 {
  // Read the 9 floats as columns c0, c1, c2 (file order).
  let r = [
    [m9[0]!, m9[3]!, m9[6]!],
    [m9[1]!, m9[4]!, m9[7]!],
    [m9[2]!, m9[5]!, m9[8]!],
  ]; // r[row][col]
  if (conv === "swapColsT" || conv === "swapRowsT") r = [0, 1, 2].map((i) => [0, 1, 2].map((j) => r[j]![i]!));
  if (conv === "swapCols" || conv === "swapColsT") r = r.map((row) => [row[2]!, row[1]!, row[0]!]);
  else r = [r[2]!, r[1]!, r[0]!];
  const out = new Float32Array(16);
  for (let c = 0; c < 3; c++) for (let rr = 0; rr < 3; rr++) out[c * 4 + rr] = r[rr]![c]!;
  out[12] = pos[0]!;
  out[13] = pos[1]!;
  out[14] = pos[2]!;
  out[15] = 1;
  return out;
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
      o[c * 4 + r] = s;
    }
  return o;
}

/**
 * World matrix per PRP object (index 0 = ROOT). Objects are stored depth-first, so a
 * parent always comes before its children and one forward pass is enough.
 */
export function worldMatrices(prp: PrpFile, conv: MatrixConvention = DEFAULT_CONVENTION): Mat4[] {
  const out: Mat4[] = new Array(prp.objects.length);
  for (const o of prp.objects) {
    const t = o.transform;
    const local = t ? localMatrix(t.matrix, t.position, conv) : localMatrix(new Float32Array([0, 0, 1, 0, 1, 0, 1, 0, 0]), [0, 0, 0], conv);
    out[o.index] = o.parent < 0 ? local : multiply(out[o.parent]!, local);
  }
  return out;
}

/**
 * Glacier uses a left-handed (Direct3D) world; three.js and glTF are right-handed.
 * Verified on M00: without this, sign texts read mirrored ("ATRIUM" backwards).
 * Mirroring Z also turns the file's clockwise triangles into counter-clockwise ones,
 * so indices can be used as stored.
 */
export const LEFT_TO_RIGHT_HANDED: Mat4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]);

export interface Placement {
  entity: GmsEntity;
  primitive: number;
  /** World matrix in right-handed viewer space (LEFT_TO_RIGHT_HANDED applied). */
  world: Mat4;
}

/**
 * Top-level groups that are not part of the playable level (menus/HUD, templates).
 * Note: `<Mxx>_MAP.zip` is NOT filtered by name: in M02 it holds the level itself, in M00 the
 * in-game map. The in-game map is recognised by its materials instead (isHelperMaterial).
 */
export function isNonLevelGroup(name: string): boolean {
  return /^AllLevels\//i.test(name) || /^CloneGroup_/i.test(name);
}

/**
 * Materials that are not drawn as world geometry:
 * - library paths `_Glacier/` (engine helpers: WorldColi, Collision, InsideBound, …) and `Screens/` (in-game map UI);
 * - materials whose diffuse texture is under `_TEST/` (bright green `_TEST/Worldcoli` debug texture).
 * Not a filter: the `AlwaysInShadowMaterialNNN` name. 603 of the 634 such materials on M00 have real textures.
 * `diffuseTexture` is the name of the material's mapDiffuse texture, if known.
 */
export const isHelperMaterial = (name: string, diffuseTexture = ""): boolean =>
  /^(_Glacier|Screens)\//i.test(name) || /^_TEST\//i.test(diffuseTexture);

/**
 * One placement per GMS entity that has a primitive. `entities[i]` is PRP object i + 1.
 * With `levelOnly`, subtrees under non-level top-level groups are skipped.
 */
export function placements(
  entities: GmsEntity[],
  prp: PrpFile,
  opts: { levelOnly?: boolean; convention?: MatrixConvention; types?: ReadonlySet<number> } = {},
): Placement[] {
  if (prp.objects.length !== entities.length + 1) {
    throw new Error(`PRP has ${prp.objects.length} objects, GMS has ${entities.length} entities (+ROOT expected)`);
  }
  const world = worldMatrices(prp, opts.convention);
  // Top-level ancestor (child of ROOT) per object.
  const top = new Int32Array(prp.objects.length);
  for (const o of prp.objects) top[o.index] = o.parent <= 0 ? o.index : top[o.parent]!;
  const out: Placement[] = [];
  for (const e of entities) {
    if (!e.primitive) continue;
    if (opts.types && !opts.types.has(e.typeId)) continue;
    const idx = e.index + 1;
    if (opts.levelOnly) {
      const t = top[idx]!;
      if (t > 0 && isNonLevelGroup(entities[t - 1]!.name)) continue;
    }
    out.push({ entity: e, primitive: e.primitive, world: multiply(LEFT_TO_RIGHT_HANDED, world[idx]!) });
  }
  return out;
}
