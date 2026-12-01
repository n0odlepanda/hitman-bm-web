import { normalizePath, type DirEntry, type GameFileSource } from "./GameFileSource.ts";

/**
 * Dev-only source: talks to the `gamedata` Vite plugin (see vite-plugin-gamedata.ts),
 * which serves files straight from HBM_PATH on the developer's machine.
 * In a production build the endpoint does not exist and `probe()` returns null.
 */
export class DevSource implements GameFileSource {
  readonly kind = "dev" as const;
  private constructor(readonly label: string) {}

  static async probe(): Promise<DevSource | null> {
    try {
      const res = await fetch("/gamedata/__status");
      if (!res.ok || !res.headers.get("content-type")?.includes("application/json")) return null;
      const body = (await res.json()) as { ok?: boolean; root?: string };
      return body.ok ? new DevSource(body.root ?? "HBM_PATH") : null;
    } catch {
      return null;
    }
  }

  async list(dir = ""): Promise<DirEntry[]> {
    const res = await fetch(`/gamedata/__list?dir=${encodeURIComponent(normalizePath(dir))}`);
    if (!res.ok) throw new Error(`list ${dir}: HTTP ${res.status}`);
    return (await res.json()) as DirEntry[];
  }

  async read(path: string): Promise<ArrayBuffer> {
    const url = "/gamedata/" + normalizePath(path).split("/").map(encodeURIComponent).join("/");
    const res = await fetch(url);
    if (!res.ok) throw new Error(`read ${path}: HTTP ${res.status}`);
    return res.arrayBuffer();
  }
}
