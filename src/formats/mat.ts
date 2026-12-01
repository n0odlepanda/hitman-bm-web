/**
 * MAT: material library. See docs/FORMATS.md §8. Worked out in this project from hexdumps.
 *
 * Header: u32 class table, u32 instance table (2048 slots), u32 0, u32 table 3.
 * PRM meshes refer to materials by instance-table index (mesh header +0x12).
 * Each instance = 0x30-byte header (+0x04 class index, +0x1C pointer to its property tree).
 * Property tree = 16-byte records { char[4] tag (reversed), u32 a, u32 b, u32 kind }:
 *   kind 3: container, b children starting at offset a
 *   kind 2: inline integer a
 *   kind 1: b bytes at offset a (strings include the NUL)
 *   kind 0: float(s): b == 1 -> inline f32 bits in a, else b floats at offset a
 */

export interface TextureSlot {
  /** Texture id in the level's TEX. */
  id: number;
  tileU: string;
  tileV: string;
}

export interface RenderState {
  blend: boolean;
  /** e.g. "TRANS", "TRANS_ON_OPAQUE", "ADD"; undefined when blending is off. */
  blendMode?: string;
  opacity: number;
  alphaTest: boolean;
  alphaRef: number;
  cull: string;
  zBias: number;
  zOffset: number;
}

export interface Material {
  index: number;
  name: string;
  classIndex: number;
  renderState: RenderState;
  /** Enabled texture slots by name, e.g. mapDiffuse, mapNormal, mapSpecularMask. */
  textures: Record<string, TextureSlot>;
  diffuseColor?: [number, number, number, number];
}

interface Rec {
  tag: string;
  a: number;
  b: number;
  kind: number;
  at: number;
}

const SLOTS = 2048;

export class MatFile {
  private readonly v: DataView;
  private readonly instTable: number;
  private readonly cache = new Map<number, Material | null>();

  constructor(private readonly data: Uint8Array) {
    this.v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.instTable = this.v.getUint32(4, true);
    if (this.instTable + SLOTS * 4 > data.byteLength) throw new Error("MAT: instance table out of bounds");
  }

  get(index: number): Material | null {
    if (this.cache.has(index)) return this.cache.get(index)!;
    const m = this.read(index);
    this.cache.set(index, m);
    return m;
  }

  count(): number {
    let n = 0;
    for (let i = 0; i < SLOTS; i++) if (this.v.getUint32(this.instTable + i * 4, true)) n++;
    return n;
  }

  private read(index: number): Material | null {
    if (index < 0 || index >= SLOTS) return null;
    const o = this.v.getUint32(this.instTable + index * 4, true);
    if (!o) return null;
    const classIndex = this.v.getUint32(o + 4, true);
    const root = this.rec(this.v.getUint32(o + 0x1c, true));
    if (!root || root.tag !== "INST") return null;
    const kids = this.children(root);
    const name = this.str(kids.find((k) => k.tag === "NAME"));
    const bind = kids.find((k) => k.tag === "BIND");
    const mat: Material = {
      index,
      name,
      classIndex,
      renderState: { blend: false, opacity: 1, alphaTest: false, alphaRef: 254, cull: "DontCare", zBias: 0, zOffset: 0 },
      textures: {},
    };
    for (const prop of bind ? this.children(bind) : []) {
      const p = this.children(prop);
      const get = (t: string) => p.find((k) => k.tag === t);
      const enabled = (get("ENAB")?.a ?? 0) !== 0;
      if (prop.tag === "RSTA") {
        const rs = mat.renderState;
        rs.blend = (get("BENA")?.a ?? 0) !== 0;
        const bm = get("BMOD");
        if (bm) rs.blendMode = this.str(bm);
        rs.opacity = this.float(get("OPAC")) ?? 1;
        rs.alphaTest = (get("ATST")?.a ?? 0) !== 0;
        rs.alphaRef = get("AREF")?.a ?? 254;
        const cull = get("CULL");
        if (cull) rs.cull = this.str(cull);
        rs.zBias = get("ZBIA")?.a ?? 0;
        rs.zOffset = this.float(get("ZOFF")) ?? 0;
      } else if (prop.tag === "TEXT" && enabled) {
        const slot = this.str(get("NAME"));
        const id = get("TXID");
        if (slot && id) mat.textures[slot] = { id: id.a, tileU: this.str(get("TILU")), tileV: this.str(get("TILV")) };
      } else if (prop.tag === "COLO" && enabled && this.str(get("NAME")) === "v4DiffuseColor") {
        const c = this.floats(get("VALU"));
        if (c && c.length === 4) mat.diffuseColor = [c[0]!, c[1]!, c[2]!, c[3]!];
      }
    }
    return mat;
  }

  private rec(at: number): Rec | null {
    if (at <= 0 || at + 16 > this.data.byteLength) return null;
    const d = this.data;
    const tag = String.fromCharCode(d[at + 3]!, d[at + 2]!, d[at + 1]!, d[at]!);
    if (!/^[A-Z]{4}$/.test(tag)) return null;
    return { tag, a: this.v.getUint32(at + 4, true), b: this.v.getUint32(at + 8, true), kind: this.v.getUint32(at + 12, true), at };
  }

  private children(r: Rec): Rec[] {
    if (r.kind !== 3) return [];
    const out: Rec[] = [];
    for (let i = 0; i < r.b; i++) {
      const c = this.rec(r.a + i * 16);
      if (c) out.push(c);
    }
    return out;
  }

  private str(r: Rec | undefined): string {
    if (!r || r.kind !== 1) return "";
    let s = "";
    for (let i = 0; i < r.b; i++) {
      const ch = this.data[r.a + i]!;
      if (!ch) break;
      s += String.fromCharCode(ch);
    }
    return s;
  }

  private float(r: Rec | undefined): number | undefined {
    if (!r || r.kind !== 0) return undefined;
    if (r.b === 1) {
      const tmp = new DataView(new ArrayBuffer(4));
      tmp.setUint32(0, r.a, true);
      return tmp.getFloat32(0, true);
    }
    return this.v.getFloat32(r.a, true);
  }

  private floats(r: Rec | undefined): number[] | undefined {
    if (!r || r.kind !== 0) return undefined;
    if (r.b === 1) return [this.float(r)!];
    return Array.from({ length: r.b }, (_, i) => this.v.getFloat32(r.a + i * 4, true));
  }
}
