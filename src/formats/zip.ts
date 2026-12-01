/**
 * Scene ZIPs (Scenes/<mission>/<scene>.ZIP) are standard zip archives (deflate).
 * Thin wrapper over fflate that works on a plain ArrayBuffer in browser and Node.
 */
import { unzipSync } from "fflate";

export interface ZipEntry {
  name: string;
  /** Uncompressed size in bytes. */
  size: number;
  /** Compressed size in bytes. */
  compressedSize: number;
  /** 0 = stored, 8 = deflate. */
  compression: number;
}

const asU8 = (b: ArrayBuffer | Uint8Array) => (b instanceof Uint8Array ? b : new Uint8Array(b));

/** List all entries without decompressing anything. */
export function listZip(data: ArrayBuffer | Uint8Array): ZipEntry[] {
  const out: ZipEntry[] = [];
  unzipSync(asU8(data), {
    filter: (f) => {
      out.push({ name: f.name, size: f.originalSize, compressedSize: f.size, compression: f.compression });
      return false;
    },
  });
  return out;
}

/** Decompress the entries for which `pick(name)` returns true. Keys are the entry names. */
export function extractZip(data: ArrayBuffer | Uint8Array, pick: (name: string) => boolean): Map<string, Uint8Array> {
  return new Map(Object.entries(unzipSync(asU8(data), { filter: (f) => pick(f.name) })));
}

/**
 * Level assets are found by extension, one per kind (like BMEdit's ZIPLevelAssetProvider):
 * e.g. `findAsset(entries, "PRM")` -> "Scenes/M00/M00_main.PRM".
 */
export function findAsset(entries: ZipEntry[], ext: string): ZipEntry | undefined {
  const suffix = "." + ext.toUpperCase();
  return entries.find((e) => e.name.toUpperCase().endsWith(suffix) && e.name.toUpperCase().startsWith("SCENES/"));
}

/** Convenience: extract one level asset by extension. */
export function readAsset(data: ArrayBuffer | Uint8Array, ext: string): Uint8Array | undefined {
  const e = findAsset(listZip(data), ext);
  return e ? extractZip(data, (n) => n === e.name).get(e.name) : undefined;
}
