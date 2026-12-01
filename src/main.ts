import { walk, type GameFileSource } from "./io/GameFileSource.ts";
import { FileListSource, HandleSource, supportsDirectoryPicker } from "./io/PickerSource.ts";
import { autoSelectSource } from "./io/selectSource.ts";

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

async function useSource(src: GameFileSource) {
  actionsEl.hidden = true;
  const kind = src.kind === "dev" ? "DevSource (HBM_PATH via Vite dev-server)" : "PickerSource (gekozen map)";
  setStatus(`Actieve bron: ${kind} — ${src.label}. Bestanden tellen…`, "ok");
  let count = 0;
  let bytes = 0;
  const byExt = new Map<string, number>();
  for await (const f of walk(src)) {
    count++;
    bytes += f.size ?? 0;
    const ext = f.name.includes(".") ? f.name.split(".").pop()!.toUpperCase() : "(geen)";
    byExt.set(ext, (byExt.get(ext) ?? 0) + 1);
  }
  setStatus(`Actieve bron: ${kind} — ${src.label}. ${count} bestanden, ${fmtBytes(bytes)}.`, "ok");
  const hasScenes = (await src.list()).some((e) => e.isDir && e.name.toLowerCase() === "scenes");
  summaryEl.textContent =
    (hasScenes ? "" : "⚠ Geen map 'Scenes' gevonden. Is dit wel de Blood Money-installatiemap?\n\n") +
    [...byExt.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([ext, n]) => `${ext.padEnd(8)} ${n}`)
      .join("\n");
}

async function main() {
  const auto = await autoSelectSource();
  if (auto) return useSource(auto);

  setStatus("Geen bron actief. Kies de installatiemap van Hitman: Blood Money. Er wordt niets geüpload.", "warn");
  actionsEl.hidden = false;

  if (supportsDirectoryPicker()) {
    const pick = $("pick");
    pick.hidden = false;
    pick.onclick = async () => {
      try {
        await useSource(await HandleSource.pick());
      } catch (e) {
        if ((e as DOMException).name !== "AbortError") setStatus(`Fout: ${String(e)}`, "warn");
      }
    };
    const stored = await HandleSource.storedName();
    if (stored) {
      const restore = $("restore");
      restore.hidden = false;
      restore.textContent = `Verder met "${stored}"`;
      restore.onclick = async () => {
        const src = await HandleSource.restore(true);
        if (src) await useSource(src);
        else setStatus("Toegang geweigerd. Kies de map opnieuw.", "warn");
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
