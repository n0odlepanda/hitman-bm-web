import { walk, type GameFileSource } from "./io/GameFileSource.ts";
import { FileListSource, HandleSource, supportsDirectoryPicker } from "./io/PickerSource.ts";
import { autoSelectSource } from "./io/selectSource.ts";
import { loadLevelGeometry, referencedPrimitives, type LevelGeometry } from "./formats/level.ts";
import type { MatrixConvention } from "./formats/scene.ts";
import { typeName } from "./formats/types.ts";
import { buildLevel, buildPrimitive } from "./viewer/buildLevel.ts";
import { TextureCache } from "./viewer/textures.ts";
import { Viewer } from "./viewer/Viewer.ts";
import type * as THREE from "three";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $("status");
const actionsEl = $("actions");
const summaryEl = $("summary");

function setStatus(text: string, cls: "ok" | "warn" | "" = "") {
  statusEl.textContent = text;
  statusEl.className = cls;
}

const fmtBytes = (n: number) =>
  n > 1 << 30 ? `${(n / (1 << 30)).toFixed(2)} GB` : n > 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`;

// ------------------------------------------------------------------ level list
interface LevelRef {
  mission: string;
  name: string;
  path: string;
  size: number;
}

async function findLevels(src: GameFileSource): Promise<LevelRef[]> {
  const scenes = (await src.list()).find((e) => e.isDir && e.name.toLowerCase() === "scenes");
  if (!scenes) return [];
  const out: LevelRef[] = [];
  for (const dir of (await src.list(scenes.path)).filter((e) => e.isDir)) {
    for (const f of await src.list(dir.path)) {
      if (!f.isDir && /\.zip$/i.test(f.name)) {
        out.push({ mission: dir.name, name: f.name.replace(/\.zip$/i, ""), path: f.path, size: f.size ?? 0 });
      }
    }
  }
  return out;
}

function showLevelList(src: GameFileSource, levels: LevelRef[]) {
  const list = $("levellist");
  list.textContent = "";
  const byMission = new Map<string, LevelRef[]>();
  for (const l of levels) byMission.set(l.mission, [...(byMission.get(l.mission) ?? []), l]);
  for (const [mission, ls] of byMission) {
    const box = document.createElement("div");
    box.className = "mission";
    const title = document.createElement("b");
    title.textContent = mission;
    box.appendChild(title);
    for (const l of ls.sort((a, b) => Number(/_main$/i.test(b.name)) - Number(/_main$/i.test(a.name)))) {
      const btn = document.createElement("button");
      btn.className = "lvl" + (/_main$/i.test(l.name) ? " main" : "");
      btn.textContent = `${l.name} (${fmtBytes(l.size)})`;
      btn.onclick = () => void openLevel(src, l);
      box.appendChild(btn);
    }
    list.appendChild(box);
  }
  $("levels").hidden = false;
}

// ------------------------------------------------------------------ 3D view
let viewer: Viewer | undefined;
let current: { ref: LevelRef; level: LevelGeometry; textures: TextureCache } | undefined;

/** null = whole level, number = one primitive isolated (object browser). */
let isolated: number | null = null;

function rebuild() {
  if (!viewer || !current) return;
  const colors = $<HTMLInputElement>("randomcolors").checked ? "random" : "textured";
  const textures = current.textures;
  const highestLodOnly = $<HTMLInputElement>("lod0").checked;
  // Dev: ?mx=swapCols|swapRows|swapColsT|swapRowsT to compare matrix conventions.
  const mx = new URLSearchParams(location.search).get("mx") as MatrixConvention | null;
  const built =
    isolated === null
      ? buildLevel(current.level, {
          colors,
          highestLodOnly,
          levelOnly: $<HTMLInputElement>("levelonly").checked,
          staticOnly: $<HTMLInputElement>("staticonly").checked,
          textures,
          ...(mx ? { convention: mx } : {}),
        })
      : buildPrimitive(current.level, isolated, { colors, highestLodOnly, textures });
  built.object.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
    if (m) m.wireframe = $<HTMLInputElement>("wire").checked;
  });
  viewer.setLevel(built.object, built.focus);
  const q = new URLSearchParams(location.search);
  if (isolated === null && q.has("overview")) viewer.overview();
  // Dev: ?look=x,y,z,tx,ty,tz places the camera at (x,y,z) looking at (tx,ty,tz).
  const look = q.get("look")?.split(",").map(Number);
  if (isolated === null && look && look.length === 6 && look.every(Number.isFinite)) viewer.lookFrom(look);
  // Dev: ?eye or ?eye=x,z,yawDeg puts the camera at eye level.
  if (isolated === null && q.has("eye")) {
    const [x, z, yaw] = (q.get("eye") ?? "").split(",").map(Number);
    viewer.eyeLevel(Number.isFinite(x) ? x : undefined, Number.isFinite(z) ? z : undefined, Number.isFinite(yaw) ? yaw : 0);
  }
  const s = built.bounds.getSize(built.bounds.min.clone());
  const tris = Math.round(built.triangles).toLocaleString("en");
  $("stats").textContent =
    isolated === null
      ? `${current.level.entities.length} entities · ${built.placed} placed · ${built.primitives} primitives · ${built.materials} materials · ${tris} triangles` +
        (colors === "textured" ? ` · textures: ${textures.stats.compressed} DXT on GPU, ${textures.stats.decoded} decoded${textures.usesCompressed ? "" : " (no S3TC: CPU fallback)"}` : "")
      : `primitive ${isolated} · ${tris} triangles · size ${s.x.toFixed(0)} × ${s.y.toFixed(0)} × ${s.z.toFixed(0)}`;
  $("primInfo").textContent = isolated === null ? "" : describePrimitive(current.level, isolated);
  $("showLevel").hidden = isolated === null;
}

function describePrimitive(level: LevelGeometry, id: number): string {
  const p = level.prm.primitive(id);
  const users = level.entities.filter((e) => e.primitive === id).map((e) => e.name);
  const types = [...new Set(level.entities.filter((e) => e.primitive === id).map((e) => typeName(e.typeId)))];
  const lines = [`used by ${users.length} (${types.join(", ")}): ${users.slice(0, 4).join(", ")}${users.length > 4 ? ", …" : ""}`];
  for (const m of p.meshes) {
    lines.push(`mesh #${m.chunk} tag 0x${m.tag.toString(16)} lod 0x${m.lodMask.toString(16)} mat ${m.material}`);
    for (const part of m.parts) lines.push(`  ${part.vertexCount} v (stride ${part.stride}) #${part.vertexChunk} · ${part.indices.length / 3} tris #${part.indexChunk}`);
  }
  return lines.join("\n");
}

/** Object browser: unique primitives, labelled with the first entity that uses them. */
function fillObjectBrowser(level: LevelGeometry) {
  const firstUser = new Map<number, string>();
  for (const e of level.entities) if (e.primitive && !firstUser.has(e.primitive)) firstUser.set(e.primitive, e.name);
  const list = $<HTMLSelectElement>("objlist");
  const filter = $<HTMLInputElement>("objfilter");
  const all = referencedPrimitives(level).map((id) => ({ id, label: `${firstUser.get(id) ?? "?"}  #${id}` }));
  all.sort((a, b) => a.label.localeCompare(b.label));
  const render = () => {
    const q = filter.value.trim().toLowerCase();
    list.textContent = "";
    for (const it of all) {
      if (q && !it.label.toLowerCase().includes(q)) continue;
      const opt = document.createElement("option");
      opt.value = String(it.id);
      opt.textContent = it.label;
      list.appendChild(opt);
    }
    $("objcount").textContent = `${list.options.length} / ${all.length}`;
  };
  filter.oninput = render;
  list.onchange = () => {
    isolated = Number(list.value);
    rebuild();
  };
  render();
}

async function openLevel(src: GameFileSource, ref: LevelRef) {
  $("app").hidden = true;
  $("view").hidden = false;
  const loading = $("loading");
  loading.hidden = false;
  loading.textContent = `Loading ${ref.path}…`;
  $("levelname").textContent = ref.path;
  viewer ??= new Viewer($("canvas"));
  viewer.onFps = (fps) => ($("fps").textContent = `${fps.toFixed(0)} FPS`);
  try {
    const t0 = performance.now();
    const zip = await src.read(ref.path);
    const t1 = performance.now();
    const level = loadLevelGeometry(zip);
    current?.textures.dispose();
    // ?cpudxt forces the JS DXT decoder (fallback path) for testing.
    current = { ref, level, textures: new TextureCache(level.tex, viewer.renderer, new URLSearchParams(location.search).has("cpudxt")) };
    isolated = null;
    fillObjectBrowser(level);
    $("entries").textContent = level.entries.map((e) => `${e.name.padEnd(46)} ${fmtBytes(e.size).padStart(9)}`).join("\n");
    rebuild();
    console.info(`[level] ${ref.path}: read ${(t1 - t0).toFixed(0)} ms, parse+build ${(performance.now() - t1).toFixed(0)} ms`);
    loading.hidden = true;
  } catch (e) {
    loading.textContent = `Could not load ${ref.path}: ${String(e)}`;
    console.error(e);
  }
}

for (const id of ["randomcolors", "lod0", "wire", "levelonly", "staticonly"]) $(id).addEventListener("change", rebuild);
$("overview").onclick = () => viewer?.overview();
$("eye").onclick = () => viewer?.eyeLevel();
$("showLevel").onclick = () => {
  isolated = null;
  $<HTMLSelectElement>("objlist").value = "";
  rebuild();
};
$("back").onclick = () => {
  $("view").hidden = true;
  $("app").hidden = false;
  if (document.pointerLockElement) document.exitPointerLock();
};

// ------------------------------------------------------------------ source selection
async function useSource(src: GameFileSource) {
  actionsEl.hidden = true;
  const kind = src.kind === "dev" ? "DevSource (HBM_PATH via Vite dev server)" : "PickerSource (picked folder)";
  setStatus(`Active source: ${kind} — ${src.label}. Counting files…`, "ok");
  let count = 0;
  let bytes = 0;
  for await (const f of walk(src)) {
    count++;
    bytes += f.size ?? 0;
  }
  setStatus(`Active source: ${kind} — ${src.label}. ${count} files, ${fmtBytes(bytes)}.`, "ok");
  const levels = await findLevels(src);
  if (!levels.length) {
    summaryEl.textContent = "⚠ No 'Scenes' folder with level ZIPs found. Is this really the Blood Money install folder?";
    return;
  }
  summaryEl.textContent = "";
  showLevelList(src, levels);
  // Dev convenience: ?level=Scenes/M00/M00_main.ZIP opens a level directly.
  const want = new URLSearchParams(location.search).get("level");
  const direct = want && levels.find((l) => l.path.toLowerCase() === want.toLowerCase());
  if (direct) void openLevel(src, direct);
}

async function main() {
  const auto = await autoSelectSource();
  if (auto) return useSource(auto);

  setStatus("No active source. Choose your Hitman: Blood Money install folder. Nothing is uploaded.", "warn");
  actionsEl.hidden = false;

  if (supportsDirectoryPicker()) {
    const pick = $("pick");
    pick.hidden = false;
    pick.onclick = async () => {
      try {
        await useSource(await HandleSource.pick());
      } catch (e) {
        if ((e as DOMException).name !== "AbortError") setStatus(`Error: ${String(e)}`, "warn");
      }
    };
    const stored = await HandleSource.storedName();
    if (stored) {
      const restore = $("restore");
      restore.hidden = false;
      restore.textContent = `Continue with "${stored}"`;
      restore.onclick = async () => {
        const src = await HandleSource.restore(true);
        if (src) await useSource(src);
        else setStatus("Access denied. Please choose the folder again.", "warn");
      };
    }
  } else {
    const label = $("fallback");
    label.hidden = false;
    $<HTMLInputElement>("dirinput").onchange = (ev) => {
      const files = (ev.target as HTMLInputElement).files;
      if (files && files.length) void useSource(new FileListSource(files));
    };
  }
}

void main();
