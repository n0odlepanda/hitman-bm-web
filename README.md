# hitman-bm-web

A custom browser engine that reads the **original game files of Hitman: Blood Money (PC, 2006)** and renders its levels. Same model as [OpenMW](https://openmw.org/): our own code, original data that you supply yourself.

> **Disclaimer.** This is an unofficial fan project. It is not affiliated with, endorsed by, or sponsored by IO Interactive or any other rights holder. "Hitman" and "Hitman: Blood Money" are trademarks of their respective owners. This project contains **no** game assets and does not distribute them. You need your **own legal copy** of Hitman: Blood Money (PC).

## Status

Phase 1, setup and recon. The viewer finds your installation and counts its files. Rendering levels comes in the next steps (see [CLAUDE.md](CLAUDE.md)).

## How it works for players

1. Open the site in a Chromium browser (Chrome, Edge).
2. Click **"Choose your Hitman: Blood Money folder"** and select the install folder, for example
   `C:\Program Files (x86)\Steam\steamapps\common\Hitman Blood Money`.
3. Everything is read **locally in your browser**. Nothing is uploaded. The browser remembers the folder (IndexedDB), so you only pick it once.

Firefox and Safari don't have `showDirectoryPicker`. There you fall back to a regular folder input (`<input webkitdirectory>`), which you use again on every visit.

## Local development

Requires Node 20+ and your own installation of the game.

```powershell
npm install
```

Create `.env.local` (it is in `.gitignore`):

```
HBM_PATH=C:\Program Files (x86)\Steam\steamapps\common\Hitman Blood Money
```

```powershell
npm run dev
```

In dev, a Vite plugin serves your installation read-only under `/gamedata/` (on `localhost` only, with path traversal protection). The viewer picks it up automatically, so you don't have to choose anything. The plugin does not exist in a production build.

Other commands:

| Command | What |
|---|---|
| `npm test` | Vitest. Tests on real files only run when `HBM_PATH` is set. |
| `npm run typecheck` | TypeScript strict |
| `npm run build` | Production build (without game data) |
| `npm run inspect -- tree [dir]` | Per-extension stats for (part of) the install |
| `npm run inspect -- hex <file> [offset] [length]` | Hexdump of a file in the install |

## How this is built

**With AI.** This project is built with [Claude Code](https://claude.com/claude-code), Anthropic's coding agent. The maintainer sets the direction, the rules and the milestones; Claude writes code and documentation and tests them against the real game files. Commits Claude worked on carry a `Co-Authored-By: Claude` line, so the history shows what was written by AI.

**Clean room, in small steps.** There is no decompiled or leaked code from the original. Formats are worked out like this:

1. Read what the open-source community already figured out (see [CREDITS.md](CREDITS.md), especially [BMEdit](https://github.com/ReGlacier/BMEdit)).
2. Look at the real files with hexdumps (`npm run inspect`).
3. Write the hypothesis down in [docs/FORMATS.md](docs/FORMATS.md).
4. Write a parser and test it against the local installation.
5. Whatever doesn't work goes into [docs/DEAD_ENDS.md](docs/DEAD_ENDS.md), with the reason.

**Architecture.**

```
install folder (the player's)
   │
   ├── DevSource     fetch("/gamedata/…") → Vite plugin → HBM_PATH   (dev only)
   └── PickerSource  showDirectoryPicker / <input webkitdirectory>  (everyone)
   │
   ▼  GameFileSource: list(dir), read(path) → ArrayBuffer
src/formats/*   parsers, ArrayBuffer/DataView only, run in the browser and in Node
   │
   ▼
Three.js viewer
```

- **Stack:** Vite, TypeScript (strict), Three.js, `fflate` for the level ZIPs, Vitest.
- **Parsers** use no Node APIs, so the same code runs in the browser, in the tests and in the CLI (`tools/inspect.ts`).
- **No assets in git.** `.gitignore` blocks every game extension, and before each commit we check that nothing from the game is staged.

## License and credits

See [CREDITS.md](CREDITS.md) for the open-source projects this builds on.
