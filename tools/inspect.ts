/**
 * Dev CLI to inspect files of the local install while reverse-engineering.
 * Reads only from HBM_PATH; writes nothing into the install folder.
 *
 *   npm run inspect -- tree [subdir]        extension stats for (a part of) the install
 *   npm run inspect -- hex <file> [off] [n]  hexdump of a file in the install
 */
import fs from "node:fs";
import path from "node:path";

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

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case "tree":
    tree(args[0]);
    break;
  case "hex":
    hex(args[0]!, Number(args[1] ?? 0), Number(args[2] ?? 256));
    break;
  default:
    console.log("usage: inspect tree [subdir] | hex <file> [offset] [length]");
}
