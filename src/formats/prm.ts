/**
 * PRM: level geometry ("primitives"). See docs/FORMATS.md §3.
 *
 * Container layout (header + chunk descriptor table) follows BMEdit's PRMReader
 * (https://github.com/ReGlacier/BMEdit, MIT). The object graph inside the chunks
 * (description -> mesh list -> mesh -> part list -> part -> vertex/index chunks)
 * was worked out in this project from hexdumps of the real files.
 */

export interface PrmChunk {
  offset: number;
  size: number;
  /** Descriptor field +0x8; meaning unknown (not a type tag). */
  kind: number;
}

export interface PrmPart {
  vertexCount: number;
  vertexChunk: number;
  indexChunk: number;
  /** Bytes per vertex (16, 36, 40 or 52). */
  stride: number;
  /** xyz per vertex, in file units. */
  positions: Float32Array;
  /** uv per vertex, or null for formats without UVs (stride 16). */
  uvs: Float32Array | null;
  /** Triangle list. */
  indices: Uint16Array;
}

export interface PrmMesh {
  chunk: number;
  /** First 4 bytes of the mesh header, e.g. 0x00080189 (meaning partly unknown). */
  tag: number;
  /** Byte +0x0E of the mesh header; hypothesis: LOD mask. */
  lodMask: number;
  /** u16 +0x12; hypothesis: material index. */
  material: number;
  parts: PrmPart[];
}

export interface PrmPrimitive {
  chunk: number;
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
  meshes: PrmMesh[];
}

const DESCRIPTION_MAGIC = 0x00070100; // bytes 00 01 07 00
const KNOWN_STRIDES = [0x28, 0x24, 0x34, 0x10];
/** Byte offset of the UV pair inside a vertex, per stride (see FORMATS.md §3). */
const UV_OFFSET: Record<number, number | undefined> = { 0x28: 0x14, 0x24: 0x1c };

export class PrmFile {
  readonly chunks: PrmChunk[];
  private readonly view: DataView;

  constructor(readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (data.byteLength < 16) throw new Error("PRM: file too small");
    const tableOffset = this.view.getUint32(0, true);
    const count = this.view.getUint32(4, true);
    if (this.view.getUint32(12, true) !== 0) throw new Error("PRM: header field +0xC must be 0");
    if (tableOffset + count * 16 > data.byteLength) throw new Error("PRM: chunk table out of bounds");
    this.chunks = new Array(count);
    for (let i = 0; i < count; i++) {
      const b = tableOffset + i * 16;
      const offset = this.view.getUint32(b, true);
      const size = this.view.getUint32(b + 4, true);
      if (offset + size > tableOffset) throw new Error(`PRM: chunk ${i} out of bounds`);
      this.chunks[i] = { offset, size, kind: this.view.getUint32(b + 8, true) };
    }
  }

  get count(): number {
    return this.chunks.length;
  }

  chunkBytes(i: number): Uint8Array {
    const c = this.chunk(i);
    return this.data.subarray(c.offset, c.offset + c.size);
  }

  private chunk(i: number): PrmChunk {
    const c = this.chunks[i];
    if (!c) throw new Error(`PRM: no chunk ${i}`);
    return c;
  }

  private u32(chunk: number, off: number): number {
    const c = this.chunk(chunk);
    if (off + 4 > c.size) throw new Error(`PRM: read past chunk ${chunk}`);
    return this.view.getUint32(c.offset + off, true);
  }

  private u16(chunk: number, off: number): number {
    const c = this.chunk(chunk);
    if (off + 2 > c.size) throw new Error(`PRM: read past chunk ${chunk}`);
    return this.view.getUint16(c.offset + off, true);
  }

  /** Read a list chunk: `count` chunk indices (u32). */
  private list(chunk: number, count: number): number[] {
    return Array.from({ length: count }, (_, k) => this.u32(chunk, k * 4));
  }

  isPrimitive(i: number): boolean {
    const c = this.chunks[i];
    return !!c && c.size === 64 && this.view.getUint32(c.offset, true) === DESCRIPTION_MAGIC;
  }

  /** All description chunks in the file. */
  primitiveIds(): number[] {
    const out: number[] = [];
    for (let i = 1; i < this.chunks.length; i++) if (this.isPrimitive(i)) out.push(i);
    return out;
  }

  /**
   * Decode a primitive (the chunk index GMS entities refer to).
   * Parts that do not fit the known layout are skipped, not guessed.
   */
  primitive(id: number): PrmPrimitive {
    if (!this.isPrimitive(id)) throw new Error(`PRM: chunk ${id} is not a primitive description`);
    const f = (o: number) => this.view.getFloat32(this.chunk(id).offset + o, true);
    const meshCount = this.u32(id, 0x14);
    const meshes: PrmMesh[] = [];
    for (const m of this.safeList(this.u32(id, 0x18), meshCount)) {
      if (this.chunk(m).size < 0x30) continue;
      const partCount = this.u32(m, 0x2c);
      const parts: PrmPart[] = [];
      for (const p of this.safeList(this.u32(m, 0x28), partCount)) {
        const part = this.part(p);
        if (part) parts.push(part);
      }
      meshes.push({
        chunk: m,
        tag: this.u32(m, 0),
        lodMask: this.data[this.chunk(m).offset + 0x0e]!,
        material: this.u16(m, 0x12),
        parts,
      });
    }
    return { chunk: id, bboxMin: [f(0x20), f(0x24), f(0x28)], bboxMax: [f(0x2c), f(0x30), f(0x34)], meshes };
  }

  private safeList(listChunk: number, count: number): number[] {
    if (count === 0 || count > 4096 || listChunk === 0 || listChunk >= this.chunks.length) return [];
    if (this.chunk(listChunk).size < count * 4) return [];
    return this.list(listChunk, count).filter((c) => c > 0 && c < this.chunks.length);
  }

  private part(p: number): PrmPart | null {
    if (this.chunk(p).size < 16) return null;
    const vertexCount = this.u32(p, 0);
    const vertexChunk = this.u32(p, 4);
    const indexChunk = this.u32(p, 12);
    const n = this.chunks.length;
    if (vertexCount === 0 || vertexChunk >= n || indexChunk >= n || vertexChunk === 0 || indexChunk === 0) return null;
    const stride = this.detectStride(vertexChunk, vertexCount);
    if (!stride) return null;

    const vc = this.chunk(vertexChunk);
    const positions = new Float32Array(vertexCount * 3);
    const uvOff = UV_OFFSET[stride];
    const uvs = uvOff === undefined ? null : new Float32Array(vertexCount * 2);
    for (let i = 0; i < vertexCount; i++) {
      const b = vc.offset + i * stride;
      positions[i * 3] = this.view.getFloat32(b, true);
      positions[i * 3 + 1] = this.view.getFloat32(b + 4, true);
      positions[i * 3 + 2] = this.view.getFloat32(b + 8, true);
      if (uvs) {
        uvs[i * 2] = this.view.getFloat32(b + uvOff!, true);
        uvs[i * 2 + 1] = this.view.getFloat32(b + uvOff! + 4, true);
      }
    }

    // Index chunk: u16 unknown, u16 index count, then u16 indices (triangle list).
    const ic = this.chunk(indexChunk);
    const indexCount = this.u16(indexChunk, 2);
    if (indexCount % 3 !== 0 || 4 + indexCount * 2 > ic.size) return null;
    const indices = new Uint16Array(indexCount);
    for (let i = 0; i < indexCount; i++) {
      const idx = this.view.getUint16(ic.offset + 4 + i * 2, true);
      if (idx >= vertexCount) return null;
      indices[i] = idx;
    }
    return { vertexCount, vertexChunk, indexChunk, stride, positions, uvs, indices };
  }

  /** Chunk sizes are padded to 16 bytes, so pick the stride whose padded size matches. */
  private detectStride(chunk: number, vertexCount: number): number | null {
    const c = this.chunk(chunk);
    const padded = (s: number) => Math.ceil((s * vertexCount) / 16) * 16;
    const fits = KNOWN_STRIDES.filter((s) => padded(s) === c.size || s * vertexCount === c.size);
    if (fits.length <= 1) return fits[0] ?? null;
    // Ambiguous for tiny buffers: 0x28 vertices end in CD CD CD CD padding.
    if (fits.includes(0x28) && this.view.getUint32(c.offset + 0x24, true) === 0xcdcdcdcd) return 0x28;
    return fits.find((s) => s !== 0x28) ?? null;
  }
}
