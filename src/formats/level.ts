/**
 * Ties the per-level assets of a scene ZIP together: geometry, scene tree, materials, textures.
 */
import { extractZip, findAsset, listZip, type ZipEntry } from "./zip.ts";
import { parseGmsEntities, type GmsEntity } from "./gms.ts";
import { PrmFile } from "./prm.ts";
import { parsePrp, type PrpFile } from "./prp.ts";
import { MatFile } from "./mat.ts";
import { TexFile } from "./tex.ts";

export interface LevelGeometry {
  entries: ZipEntry[];
  entities: GmsEntity[];
  prm: PrmFile;
  prp: PrpFile;
  mat: MatFile;
  tex: TexFile;
}

export function loadLevelGeometry(zip: ArrayBuffer | Uint8Array): LevelGeometry {
  const entries = listZip(zip);
  const want = ["PRM", "GMS", "BUF", "PRP", "MAT", "TEX"].map((ext) => {
    const e = findAsset(entries, ext);
    if (!e) throw new Error(`Level ZIP has no .${ext}`);
    return e.name;
  });
  const files = extractZip(zip, (n) => want.includes(n));
  const [prm, gms, buf, prp, mat, tex] = want.map((n) => files.get(n)!);
  return {
    entries,
    entities: parseGmsEntities(gms!, buf!),
    prm: new PrmFile(prm!),
    prp: parsePrp(prp!),
    mat: new MatFile(mat!),
    tex: new TexFile(tex!),
  };
}

/** Unique primitive ids referenced by GMS entities that the PRM can decode. */
export function referencedPrimitives(level: LevelGeometry): number[] {
  const ids = new Set<number>();
  for (const e of level.entities) if (e.primitive && level.prm.isPrimitive(e.primitive)) ids.add(e.primitive);
  return [...ids].sort((a, b) => a - b);
}
