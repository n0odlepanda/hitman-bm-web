import { walk, type GameFileSource } from "./io/GameFileSource.ts";
import { FileListSource, HandleSource, supportsDirectoryPicker } from "./io/PickerSource.ts";
import { autoSelectSource } from "./io/selectSource.ts";
import { loadLevelGeometry, type LevelGeometry } from "./formats/level.ts";
import { buildLevel } from "./viewer/buildLevel.ts";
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
let current: { ref: LevelRef; level: LevelGeometry } | undefined;

function rebuild() {
  if (!viewer || !current) return;
  const built = buildLevel(current.level, {
    colors: $<HTMLInputElement>("randomcolors").checked ? "random" : "grey",
    highestLodOnly: $<HTMLInputElement>("lod0").checked,
  });
  built.object.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
    if (m) m.wireframe = $<HTMLInputElement>("wire").checked;
  });
  viewer.setLevel(built.object, built.focus);
  const s = built.bounds.getSize(built.bounds.min.clone());
  $("stats").textContent =
    `${current.level.entities.length} entities · ${built.primitives} primitives · ${Math.round(built.triangles).toLocaleString("en")} triangles · ` +
    `extent ${s.x.toFixed(0)} × ${s.y.toFixed(0)} × ${s.z.toFixed(0)}`;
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
    current = { ref, level };
    $("entries").textContent = level.entries.map((e) => `${e.name.padEnd(46)} ${fmtBytes(e.size).padStart(9)}`).join("\n");
    rebuild();
    console.info(`[level] ${ref.path}: read ${(t1 - t0).toFixed(0)} ms, parse+build ${(performance.now() - t1).toFixed(0)} ms`);
    loading.hidden = true;
  } catch (e) {
    loading.textContent = `Could not load ${ref.path}: ${String(e)}`;
    console.error(e);
  }
}

for (const id of ["randomcolors", "lod0", "wire"]) $(id).addEventListener("change", rebuild);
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
