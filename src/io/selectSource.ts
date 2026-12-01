import { DevSource } from "./DevSource.ts";
import type { GameFileSource } from "./GameFileSource.ts";
import { HandleSource } from "./PickerSource.ts";

/**
 * Automatic choice: in `vite dev` with HBM_PATH configured -> DevSource.
 * Otherwise try a previously picked folder (without prompting). Returns null if
 * the player still has to pick a folder (needs a user gesture).
 */
export async function autoSelectSource(): Promise<GameFileSource | null> {
  if (import.meta.env.DEV) {
    const dev = await DevSource.probe();
    if (dev) return dev;
  }
  if ("showDirectoryPicker" in window) {
    return HandleSource.restore(false);
  }
  return null;
}
