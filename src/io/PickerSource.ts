import { normalizePath, type DirEntry, type GameFileSource } from "./GameFileSource.ts";

/**
 * Source backed by a folder the player picked themselves.
 *  - Preferred: File System Access API (`showDirectoryPicker`), handle persisted in IndexedDB.
 *  - Fallback: `<input type="file" webkitdirectory>` (Firefox/Safari), kept in memory only.
 * Everything is read locally; nothing is uploaded.
 */

// ---------------------------------------------------------------- IndexedDB handle store
const DB_NAME = "hitman-bm-web";
const STORE = "handles";
const KEY = "install-root";

function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => open.result.close();
    };
  });
}

export const supportsDirectoryPicker = (): boolean =>
  typeof window !== "undefined" && "showDirectoryPicker" in window;

// ---------------------------------------------------------------- FS Access implementation
export class HandleSource implements GameFileSource {
  readonly kind = "picker" as const;
  readonly label: string;
  constructor(private readonly root: FileSystemDirectoryHandle) {
    this.label = root.name;
  }

  /** Ask the user to pick the install folder. Must be called from a user gesture. */
  static async pick(): Promise<HandleSource> {
    const handle = await window.showDirectoryPicker({ id: "hbm-install", mode: "read" });
    await idb("readwrite", (s) => s.put(handle, KEY));
    return new HandleSource(handle);
  }

  /** Restore a previously picked handle. `requestPermission` needs a user gesture. */
  static async restore(requestPermission: boolean): Promise<HandleSource | null> {
    const handle = await idb<FileSystemDirectoryHandle | undefined>("readonly", (s) => s.get(KEY)).catch(
      () => undefined,
    );
    if (!handle) return null;
    let state = await handle.queryPermission({ mode: "read" });
    if (state === "prompt" && requestPermission) state = await handle.requestPermission({ mode: "read" });
    return state === "granted" ? new HandleSource(handle) : null;
  }

  static async storedName(): Promise<string | null> {
    const h = await idb<FileSystemDirectoryHandle | undefined>("readonly", (s) => s.get(KEY)).catch(() => undefined);
    return h?.name ?? null;
  }

  static async forget(): Promise<void> {
    await idb("readwrite", (s) => s.delete(KEY));
  }

  private async resolveDir(path: string): Promise<FileSystemDirectoryHandle> {
    let dir = this.root;
    for (const seg of normalizePath(path).split("/").filter(Boolean)) {
      dir = await childCI(dir, seg, "directory");
    }
    return dir;
  }

  async list(dir = ""): Promise<DirEntry[]> {
    const base = normalizePath(dir);
    const h = await this.resolveDir(base);
    const out: DirEntry[] = [];
    for await (const child of h.values()) {
      const path = base ? `${base}/${child.name}` : child.name;
      if (child.kind === "directory") out.push({ name: child.name, path, isDir: true });
      else out.push({ name: child.name, path, isDir: false, size: (await child.getFile()).size });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async read(path: string): Promise<ArrayBuffer> {
    const parts = normalizePath(path).split("/");
    const fileName = parts.pop()!;
    const dir = await this.resolveDir(parts.join("/"));
    const fh = await childCI(dir, fileName, "file");
    return (await fh.getFile()).arrayBuffer();
  }
}

async function childCI(dir: FileSystemDirectoryHandle, name: string, kind: "directory"): Promise<FileSystemDirectoryHandle>;
async function childCI(dir: FileSystemDirectoryHandle, name: string, kind: "file"): Promise<FileSystemFileHandle>;
async function childCI(
  dir: FileSystemDirectoryHandle,
  name: string,
  kind: "directory" | "file",
): Promise<FileSystemHandle> {
  try {
    return kind === "directory" ? await dir.getDirectoryHandle(name) : await dir.getFileHandle(name);
  } catch {
    const lower = name.toLowerCase();
    for await (const child of dir.values()) {
      if (child.kind === kind && child.name.toLowerCase() === lower) return child;
    }
    throw new Error(`Not found: ${name} in ${dir.name}`);
  }
}

// ---------------------------------------------------------------- <input webkitdirectory> fallback
export class FileListSource implements GameFileSource {
  readonly kind = "picker" as const;
  readonly label: string;
  /** lower-case path -> File */
  private readonly files = new Map<string, File>();
  /** lower-case dir path -> entries */
  private readonly dirs = new Map<string, Map<string, DirEntry>>();

  constructor(list: FileList | File[]) {
    const arr = Array.from(list);
    // webkitRelativePath = "<picked folder>/sub/file"; strip the picked folder itself.
    this.label = arr[0]?.webkitRelativePath.split("/")[0] ?? "folder";
    for (const f of arr) {
      const rel = normalizePath(f.webkitRelativePath).split("/").slice(1).join("/");
      if (!rel) continue;
      this.files.set(rel.toLowerCase(), f);
      const parts = rel.split("/");
      for (let i = 0; i < parts.length; i++) {
        const parent = parts.slice(0, i).join("/");
        const path = parts.slice(0, i + 1).join("/");
        const isDir = i < parts.length - 1;
        const key = parent.toLowerCase();
        let m = this.dirs.get(key);
        if (!m) this.dirs.set(key, (m = new Map()));
        if (!m.has(path.toLowerCase())) {
          m.set(path.toLowerCase(), { name: parts[i]!, path, isDir, ...(isDir ? {} : { size: f.size }) });
        }
      }
    }
  }

  async list(dir = ""): Promise<DirEntry[]> {
    const m = this.dirs.get(normalizePath(dir).toLowerCase());
    if (!m) throw new Error(`Not a directory: ${dir}`);
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async read(path: string): Promise<ArrayBuffer> {
    const f = this.files.get(normalizePath(path).toLowerCase());
    if (!f) throw new Error(`Not found: ${path}`);
    return f.arrayBuffer();
  }
}
