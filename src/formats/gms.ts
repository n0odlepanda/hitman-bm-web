/**
 * GMS: scene graph. See docs/FORMATS.md §4.
 * Header, raw-deflate body and the entity table layout follow BMEdit's GMSReader /
 * GMSEntries / GMSGeomEntity (https://github.com/ReGlacier/BMEdit, MIT).
 * Only the fields verified against the real files are decoded here.
 */
import { inflateSync } from "fflate";

export interface GmsEntity {
  index: number;
  name: string;
  /** PRM description chunk, 0 = none. */
  primitive: number;
  typeId: number;
  instanceId: number;
  /** Top byte of the table reference; meaning unknown. */
  flags: number;
}

export function decompressGms(gms: Uint8Array): Uint8Array {
  const v = new DataView(gms.buffer, gms.byteOffset, gms.byteLength);
  const size = v.getUint32(0, true);
  const raw = gms[8] !== 0;
  const body = raw ? gms.subarray(9) : inflateSync(gms.subarray(9), { out: new Uint8Array(size) });
  if (body.byteLength !== size && !raw) throw new Error(`GMS: inflated ${body.byteLength}, expected ${size}`);
  return body;
}

function cstring(u8: Uint8Array, off: number): string {
  let end = off;
  while (end < u8.length && u8[end] !== 0) end++;
  let s = "";
  for (let i = off; i < end; i++) s += String.fromCharCode(u8[i]!);
  return s;
}

/** Parse the entity table. `buf` is the level's .BUF (string pool). */
export function parseGmsEntities(gms: Uint8Array, buf: Uint8Array): GmsEntity[] {
  const body = decompressGms(gms);
  const v = new DataView(body.buffer, body.byteOffset, body.byteLength);
  if (v.getUint32(4, true) !== 0 || v.getUint32(8, true) !== 0 || v.getUint32(12, true) !== 4) {
    throw new Error("GMS: unexpected signature (0x4, 0x8, 0xC should be 0, 0, 4)");
  }
  const table = v.getUint32(0, true);
  const count = v.getUint32(table, true);
  const out: GmsEntity[] = [];
  for (let i = 0; i < count; i++) {
    const ref = v.getUint32(table + 4 + i * 8, true);
    const at = 4 * (ref & 0xffffff);
    out.push({
      index: i,
      name: cstring(buf, v.getUint32(at, true)),
      primitive: v.getUint32(at + 0x0c, true),
      typeId: v.getUint32(at + 0x14, true),
      instanceId: v.getUint32(at + 0x30, true),
      flags: ref >>> 24,
    });
  }
  return out;
}
