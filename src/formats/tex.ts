/**
 * TEX: level texture pack. See docs/FORMATS.md §7.
 *
 * Layout verified against M00 (all 1111 entries): header with two 2048-slot offset tables;
 * table 1 slot = texture id (MAT TXID); each entry = 0x24-byte header, name, then per mip
 * level `u32 size + data`; palettised formats append `u32 count + count * 4 bytes`.
 * The entry-header field order was first read in ReHitmanTools (GPLv2) for understanding;
 * this implementation is our own.
 */

export type TexFormat = "DXT1" | "DXT3" | "RGBA" | "U8V8" | "I8" | "PALN" | "PALO" | string;

export interface TexMip {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface TexEntry {
  id: number;
  name: string;
  format: TexFormat;
  width: number;
  height: number;
  mips: TexMip[];
  /** PALN/PALO only: `count` colours, 4 bytes each (R, G, B, A ~, see FORMATS.md). */
  palette?: Uint8Array;
}

const SLOTS = 2048;

export class TexFile {
  private readonly v: DataView;
  private readonly table: number;

  constructor(private readonly data: Uint8Array) {
    this.v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.table = this.v.getUint32(0, true);
    if (this.table + SLOTS * 4 > data.byteLength) throw new Error("TEX: table 1 out of bounds");
  }

  private offset(id: number): number {
    return id >= 0 && id < SLOTS ? this.v.getUint32(this.table + id * 4, true) : 0;
  }

  has(id: number): boolean {
    return this.offset(id) !== 0;
  }

  ids(): number[] {
    const out: number[] = [];
    for (let i = 0; i < SLOTS; i++) if (this.offset(i)) out.push(i);
    return out;
  }

  /** Format and size only (cheap). */
  info(id: number): { format: TexFormat; width: number; height: number; name: string } | null {
    const o = this.offset(id);
    if (!o) return null;
    return { format: this.fourcc(o + 4), height: this.v.getUint16(o + 16, true), width: this.v.getUint16(o + 18, true), name: this.cstring(o + 0x24) };
  }

  get(id: number): TexEntry | null {
    const o = this.offset(id);
    if (!o) return null;
    const size = this.v.getUint32(o, true);
    const end = o + size + 4;
    const format = this.fourcc(o + 4);
    const height = this.v.getUint16(o + 16, true);
    const width = this.v.getUint16(o + 18, true);
    const mipCount = this.v.getUint32(o + 20, true);
    const name = this.cstring(o + 0x24);
    let p = o + 0x24 + name.length + 1;
    const mips: TexMip[] = [];
    for (let m = 0; m < mipCount; m++) {
      const s = this.v.getUint32(p, true);
      if (p + 4 + s > end) throw new Error(`TEX ${id}: mip ${m} out of bounds`);
      mips.push({ width: Math.max(1, width >> m), height: Math.max(1, height >> m), data: this.data.subarray(p + 4, p + 4 + s) });
      p += 4 + s;
    }
    const entry: TexEntry = { id, name, format, width, height, mips };
    if (format === "PALN" || format === "PALO") {
      const count = this.v.getUint32(p, true);
      entry.palette = this.data.subarray(p + 4, p + 4 + count * 4);
    }
    return entry;
  }

  private fourcc(o: number): string {
    const d = this.data;
    return String.fromCharCode(d[o + 3]!, d[o + 2]!, d[o + 1]!, d[o]!).trim();
  }

  private cstring(o: number): string {
    let e = o;
    while (e < this.data.length && this.data[e] !== 0) e++;
    let s = "";
    for (let i = o; i < e; i++) s += String.fromCharCode(this.data[i]!);
    return s;
  }
}

// ------------------------------------------------------------------ CPU decoders (fallback + tools)

function rgb565(c: number, out: Uint8Array, o: number) {
  const r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31;
  out[o] = (r << 3) | (r >> 2);
  out[o + 1] = (g << 2) | (g >> 4);
  out[o + 2] = (b << 3) | (b >> 2);
}

/** Decode DXT1 or DXT3 blocks to RGBA8. */
export function decodeDxt(src: Uint8Array, width: number, height: number, kind: "DXT1" | "DXT3"): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  const blockSize = kind === "DXT1" ? 8 : 16;
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  const palette = new Uint8Array(16);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      const b = (by * bw + bx) * blockSize;
      if (b + blockSize > src.length) return out;
      const c = kind === "DXT3" ? b + 8 : b;
      const c0 = src[c]! | (src[c + 1]! << 8);
      const c1 = src[c + 2]! | (src[c + 3]! << 8);
      rgb565(c0, palette, 0);
      rgb565(c1, palette, 4);
      palette[3] = palette[7] = 255;
      if (c0 > c1 || kind === "DXT3") {
        for (let k = 0; k < 3; k++) {
          palette[8 + k] = (2 * palette[k]! + palette[4 + k]!) / 3;
          palette[12 + k] = (palette[k]! + 2 * palette[4 + k]!) / 3;
        }
        palette[11] = palette[15] = 255;
      } else {
        for (let k = 0; k < 3; k++) palette[8 + k] = (palette[k]! + palette[4 + k]!) / 2;
        palette[11] = 255;
        palette[12] = palette[13] = palette[14] = palette[15] = 0; // 1-bit transparent
      }
      const bits = src[c + 4]! | (src[c + 5]! << 8) | (src[c + 6]! << 16) | (src[c + 7]! << 24);
      for (let py = 0; py < 4; py++)
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px, y = by * 4 + py;
          if (x >= width || y >= height) continue;
          const i = py * 4 + px;
          const sel = (bits >>> (i * 2)) & 3;
          const o = (y * width + x) * 4;
          out[o] = palette[sel * 4]!;
          out[o + 1] = palette[sel * 4 + 1]!;
          out[o + 2] = palette[sel * 4 + 2]!;
          if (kind === "DXT3") {
            const a = (src[b + (i >> 1)]! >> ((i & 1) * 4)) & 15;
            out[o + 3] = a * 17;
          } else out[o + 3] = palette[sel * 4 + 3]!;
        }
    }
  return out;
}

/** Decode any supported mip level to RGBA8. Returns null for formats we don't handle (U8V8). */
export function decodeMip(entry: TexEntry, mip: TexMip): Uint8Array | null {
  const { width, height, data } = mip;
  const n = width * height;
  switch (entry.format) {
    case "DXT1":
    case "DXT3":
      return decodeDxt(data, width, height, entry.format);
    case "RGBA":
      // Stored in R, G, B, A byte order (verified visually: the BGRA reading made wood blue).
      return data.slice(0, n * 4);
    case "I8": {
      const out = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) {
        out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = data[i]!;
        out[i * 4 + 3] = 255;
      }
      return out;
    }
    case "PALN":
    case "PALO": {
      const pal = entry.palette;
      if (!pal) return null;
      const out = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) {
        const k = data[i]! * 4;
        out[i * 4] = pal[k] ?? 0;
        out[i * 4 + 1] = pal[k + 1] ?? 0;
        out[i * 4 + 2] = pal[k + 2] ?? 0;
        out[i * 4 + 3] = entry.format === "PALO" ? (pal[k + 3] ?? 255) : 255;
      }
      return out;
    }
    default:
      return null;
  }
}
