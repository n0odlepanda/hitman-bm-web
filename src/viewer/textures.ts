import * as THREE from "three";
import { decodeMip, type TexEntry, type TexFile } from "../formats/tex.ts";

/**
 * TEX id -> three.js texture, cached.
 * DXT1/DXT3 are uploaded compressed when WEBGL_compressed_texture_s3tc is available,
 * everything else (and DXT without the extension) is decoded to RGBA on the CPU.
 * All mip levels stored in TEX are used.
 */
export class TextureCache {
  private readonly cache = new Map<number, THREE.Texture | null>();
  private readonly s3tc: boolean;
  readonly stats = { compressed: 0, decoded: 0, skipped: new Map<string, number>() };

  constructor(
    private readonly tex: TexFile,
    renderer: THREE.WebGLRenderer,
    forceCpuDecode = false,
  ) {
    this.s3tc = !forceCpuDecode && renderer.extensions.has("WEBGL_compressed_texture_s3tc");
  }

  get usesCompressed(): boolean {
    return this.s3tc;
  }

  get(id: number, wrapU = "TILED", wrapV = "TILED"): THREE.Texture | null {
    const key = id * 4 + (wrapU === "TILED" ? 0 : 1) + (wrapV === "TILED" ? 0 : 2);
    if (this.cache.has(key)) return this.cache.get(key)!;
    const t = this.create(id);
    if (t) {
      t.wrapS = wrapU === "TILED" ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.wrapT = wrapV === "TILED" ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.anisotropy = 4;
      t.needsUpdate = true;
    }
    this.cache.set(key, t);
    return t;
  }

  dispose() {
    for (const t of this.cache.values()) t?.dispose();
    this.cache.clear();
  }

  private skip(format: string) {
    const n = this.stats.skipped.get(format) ?? 0;
    if (n === 0) console.info(`[textures] skipping format ${format} (not decoded yet)`);
    this.stats.skipped.set(format, n + 1);
  }

  private create(id: number): THREE.Texture | null {
    const e = this.tex.get(id);
    if (!e || !e.mips.length) return null;
    let t: THREE.Texture | null;
    if ((e.format === "DXT1" || e.format === "DXT3") && this.s3tc) t = this.compressed(e);
    else t = this.decoded(e);
    if (t) {
      t.name = e.name;
      // DirectX UV origin is top-left and TEX rows are stored top to bottom: no flip.
      t.flipY = false;
      t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = e.mips.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
    }
    return t;
  }

  private compressed(e: TexEntry): THREE.Texture {
    this.stats.compressed++;
    const mipmaps = e.mips.map((m) => ({ data: m.data, width: m.width, height: m.height }));
    // RGBA DXT1 so 1-bit alpha (punch-through) works for alpha-tested materials.
    const format = e.format === "DXT1" ? THREE.RGBA_S3TC_DXT1_Format : THREE.RGBA_S3TC_DXT3_Format;
    return new THREE.CompressedTexture(mipmaps, e.width, e.height, format);
  }

  private decoded(e: TexEntry): THREE.Texture | null {
    const levels: { data: Uint8Array; width: number; height: number }[] = [];
    for (const m of e.mips) {
      const rgba = decodeMip(e, m);
      if (!rgba) {
        this.skip(e.format);
        return null;
      }
      levels.push({ data: rgba, width: m.width, height: m.height });
    }
    this.stats.decoded++;
    const first = levels[0]!;
    const t = new THREE.DataTexture(first.data, first.width, first.height, THREE.RGBAFormat);
    if (levels.length > 1) t.mipmaps = levels as unknown as THREE.DataTexture["mipmaps"];
    return t;
  }
}
