/**
 * Dev CLI to inspect files of the local install while reverse-engineering.
 * Reads only from HBM_PATH; writes nothing into the install folder.
 *
 *   npm run inspect -- tree [subdir]        extension stats for (a part of) the install
 *   npm run inspect -- hex <file> [off] [n]  hexdump of a file in the install
 *   npm run inspect -- zip <scene.ZIP>       list the entries of a scene ZIP
 *   npm run inspect -- prm <scene.ZIP> [id]  PRM stats, or decode one primitive
 *   npm run inspect -- glb <scene.ZIP>       export level geometry to exports/<scene>.glb (gitignored)
 *   npm run inspect -- tex <scene.ZIP> <id>  decode one texture to exports/tex/<scene>_<id>.png (gitignored)
 *   npm run inspect -- mat <scene.ZIP> <idx> print one material (render state + texture slots)
 *
 * <scene.ZIP> is relative to the install, e.g. Scenes/M00/M00_main.ZIP
 */
import fs from "node:fs";
import path from "node:path";
import { listZip } from "../src/formats/zip.ts";
import { loadLevelGeometry, referencedPrimitives } from "../src/formats/level.ts";
import { flattenPrimitive } from "../src/formats/mesh.ts";
import { writeGlb } from "../src/formats/glb.ts";
import { placements } from "../src/formats/scene.ts";
import { STATIC_GEOMETRY_TYPES } from "../src/formats/types.ts";
import { extractZip, findAsset } from "../src/formats/zip.ts";
import { TexFile, decodeMip } from "../src/formats/tex.ts";
import { MatFile } from "../src/formats/mat.ts";
import zlib from "node:zlib";

function hbmRoot(): string {
  let p = process.env.HBM_PATH;
  if (!p && fs.existsSync(".env.local")) {
    const m = /^HBM_PATH=(.*)$/m.exec(fs.readFileSync(".env.local", "utf8"));
    p = m?.[1]?.trim();
  }
  if (!p) throw new Error("HBM_PATH not set (env or .env.local)");
  return p;
}

function* walk(dir: string): Generator<{ full: string; size: number }> {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) yield* walk(full);
    else yield { full, size: fs.statSync(full).size };
  }
}

const fmt = (n: number) => (n > 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`);

function tree(sub = "") {
  const root = path.join(hbmRoot(), sub);
  const stats = new Map<string, { n: number; bytes: number }>();
  for (const f of walk(root)) {
    const ext = path.extname(f.full).toUpperCase() || "(none)";
    const s = stats.get(ext) ?? { n: 0, bytes: 0 };
    s.n++;
    s.bytes += f.size;
    stats.set(ext, s);
  }
  for (const [ext, s] of [...stats].sort((a, b) => b[1].bytes - a[1].bytes)) {
    console.log(`${ext.padEnd(10)} ${String(s.n).padStart(6)}  ${fmt(s.bytes).padStart(12)}`);
  }
}

function hex(file: string, off = 0, n = 256) {
  const fd = fs.openSync(path.join(hbmRoot(), file), "r");
  const buf = Buffer.alloc(n);
  const read = fs.readSync(fd, buf, 0, n, off);
  fs.closeSync(fd);
  for (let i = 0; i < read; i += 16) {
    const row = buf.subarray(i, Math.min(i + 16, read));
    const h = [...row].map((b) => b.toString(16).padStart(2, "0")).join(" ");
    const a = [...row].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("");
    console.log(`${(off + i).toString(16).padStart(8, "0")}  ${h.padEnd(48)}  ${a}`);
  }
}

const readInstall = (rel: string) => new Uint8Array(fs.readFileSync(path.join(hbmRoot(), rel)));

function zip(rel: string) {
  const entries = listZip(readInstall(rel));
  for (const e of entries) console.log(`${e.name.padEnd(52)} ${fmt(e.size).padStart(10)}  ${e.compression === 8 ? "deflate" : "stored"}`);
  console.log(`${entries.length} entries`);
}

function prm(rel: string, id?: string) {
  const t0 = performance.now();
  const level = loadLevelGeometry(readInstall(rel));
  console.log(`loaded in ${(performance.now() - t0).toFixed(0)} ms`);
  if (id) {
    const p = level.prm.primitive(Number(id));
    const users = level.entities.filter((e) => e.primitive === p.chunk).map((e) => e.name);
    console.log(`primitive ${p.chunk} bbox ${p.bboxMin.map((x) => x.toFixed(1))} .. ${p.bboxMax.map((x) => x.toFixed(1))}  used by: ${users.slice(0, 5).join(", ")}${users.length > 5 ? " …" : ""}`);
    for (const m of p.meshes) {
      console.log(`  mesh ${m.chunk} tag=0x${m.tag.toString(16)} lodMask=0x${m.lodMask.toString(16)} material=${m.material}`);
      for (const part of m.parts) console.log(`    part: ${part.vertexCount} verts (stride ${part.stride}) in #${part.vertexChunk}, ${part.indices.length / 3} tris in #${part.indexChunk}`);
    }
    return;
  }
  const all = level.prm.primitiveIds();
  const used = referencedPrimitives(level);
  let tris = 0, parts = 0, empty = 0;
  const strides = new Map<number, number>();
  for (const id of all) {
    const p = level.prm.primitive(id);
    const ps = p.meshes.flatMap((m) => m.parts);
    if (!ps.length) empty++;
    for (const part of ps) { parts++; tris += part.indices.length / 3; strides.set(part.stride, (strides.get(part.stride) ?? 0) + 1); }
  }
  console.log(`chunks=${level.prm.count} primitives=${all.length} (referenced by GMS: ${used.length}) parts=${parts} tris=${tris} empty primitives=${empty}`);
  console.log(`strides: ${[...strides].map(([s, n]) => `${s}:${n}`).join(" ")}  entities=${level.entities.length}`);
}

/** Export the placed static level geometry (world space, Y-up) as one GLB node per placement. */
function glb(rel: string) {
  const level = loadLevelGeometry(readInstall(rel));
  const cache = new Map<number, ReturnType<typeof flattenPrimitive>>();
  const meshes = placements(level.entities, level.prp, { levelOnly: true, types: STATIC_GEOMETRY_TYPES })
    .filter((p) => level.prm.isPrimitive(p.primitive))
    .map((p) => {
      let f = cache.get(p.primitive);
      if (!f) cache.set(p.primitive, (f = flattenPrimitive(level.prm.primitive(p.primitive), { highestLodOnly: true })));
      const w = p.world;
      const pos = new Float32Array(f.positions.length);
      for (let i = 0; i < pos.length; i += 3) {
        const [x, y, z] = [f.positions[i]!, f.positions[i + 1]!, f.positions[i + 2]!];
        for (let r = 0; r < 3; r++) pos[i + r] = w[r]! * x + w[4 + r]! * y + w[8 + r]! * z + w[12 + r]!;
      }
      const h = Math.imul(p.primitive, 2654435761) >>> 0;
      return { name: p.entity.name, positions: pos, indices: f.indices, color: [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255] as [number, number, number] };
    })
    .filter((m) => m.indices.length);
  const out = path.resolve("exports", path.basename(rel).replace(/\.zip$/i, ".glb"));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, writeGlb(meshes));
  console.log(`wrote ${out} (${meshes.length} placed meshes)`);
}

function asset(rel: string, ext: string): Uint8Array {
  const zip = readInstall(rel);
  const e = findAsset(listZip(zip), ext);
  if (!e) throw new Error(`no .${ext} in ${rel}`);
  return extractZip(zip, (n) => n === e.name).get(e.name)!;
}

/** Minimal RGBA8 PNG encoder (tools only; uses node:zlib). */
function png(width: number, height: number, rgba: Uint8Array): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, body: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const tb = Buffer.concat([Buffer.from(type, "ascii"), body]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(tb));
    return Buffer.concat([len, tb, c]);
  };
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function tex(rel: string, id: string, mipArg?: string) {
  const t = new TexFile(asset(rel, "TEX"));
  const e = t.get(Number(id));
  if (!e) throw new Error(`no texture ${id}`);
  const mip = e.mips[Number(mipArg ?? 0)]!;
  const rgba = decodeMip(e, mip);
  console.log(`#${e.id} ${e.name} ${e.format} ${e.width}x${e.height}, ${e.mips.length} mips${e.palette ? `, palette ${e.palette.length / 4}` : ""}`);
  if (!rgba) return console.log("(format not decoded)");
  const out = path.resolve("exports", "tex", `${path.basename(rel).replace(/[.]zip$/i, "")}_${id}.png`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, png(mip.width, mip.height, rgba));
  console.log(`wrote ${out}`);
}

function mat(rel: string, idx: string) {
  console.log(JSON.stringify(new MatFile(asset(rel, "MAT")).get(Number(idx)), null, 2));
}

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case "tree":
    tree(args[0]);
    break;
  case "hex":
    hex(args[0]!, Number(args[1] ?? 0), Number(args[2] ?? 256));
    break;
  case "zip":
    zip(args[0]!);
    break;
  case "prm":
    prm(args[0]!, args[1]);
    break;
  case "glb":
    glb(args[0]!);
    break;
  case "tex":
    tex(args[0]!, args[1]!, args[2]);
    break;
  case "mat":
    mat(args[0]!, args[1]!);
    break;
  default:
    console.log("usage: inspect tree [subdir] | hex <file> [offset] [length] | zip <zip> | prm <zip> [id] | glb <zip> | tex <zip> <id> [mip] | mat <zip> <idx>");
}
