/**
 * Abstraction over "where the player's Hitman: Blood Money installation lives".
 *
 * Paths are always relative to the install root, use forward slashes, and are
 * matched case-insensitively (the game was built for Windows).
 *
 * Nothing behind this interface ever uploads data anywhere: DevSource reads from
 * the local Vite dev server (which reads the developer's own disk), PickerSource
 * reads from a folder the player picked in their own browser.
 */
export interface DirEntry {
  /** File or directory name (no slashes). */
  name: string;
  /** Path relative to the install root, forward slashes. */
  path: string;
  isDir: boolean;
  /** Size in bytes, files only. */
  size?: number;
}

export interface GameFileSource {
  readonly kind: "dev" | "picker";
  /** Human readable description, e.g. folder name. */
  readonly label: string;
  /** List one directory ("" = install root). Not recursive. */
  list(dir?: string): Promise<DirEntry[]>;
  /** Read a whole file. */
  read(path: string): Promise<ArrayBuffer>;
}

export function normalizePath(p: string): string {
  return p
    .replace(/\\/g, "/")
    .split("/")
    .filter((s) => s !== "" && s !== ".")
    .join("/");
}

/** Recursively walk a source. Yields files only. */
export async function* walk(src: GameFileSource, dir = ""): AsyncGenerator<DirEntry> {
  for (const e of await src.list(dir)) {
    if (e.isDir) yield* walk(src, e.path);
    else yield e;
  }
}
