# CLAUDE.md

## Goal
A browser engine that reads the original files of **Hitman: Blood Money (PC, 2006, Glacier 1)** and renders its levels. Later 47, NPCs, a playable mission. Clean recreation like OpenMW: our own code, original data supplied by the player.

## Language
Everything in the repo is in **English**: code, comments, commit messages, docs, viewer UI text. Chat reports to the maintainer are in **Dutch**.

## Hard rules (never break)
1. **No game assets in the repo or on a server.** No extracted files either. `.gitignore` covers `/gamedata`, `/exports`, `*.ZIP`, `*.PRM`, `*.TEX`, `*.GMS`, `*.PRP`, `*.BUF`, `*.ANM`, `*.SND` etc. Run `git status` before every commit and check nothing from the game is staged.
2. **The player supplies their own install.** `showDirectoryPicker` (handle in IndexedDB) with fallback `<input webkitdirectory>`. Everything local, nothing uploaded.
3. **No decompiled code from the .exe.** Ghidra etc. only as a reference to understand behaviour. Write everything ourselves.
4. **No leaked source code.**
5. README keeps the disclaimer (unofficial, not affiliated with IOI, own legal copy required).
6. Commits **may** carry a `Co-Authored-By: Claude` line (allowed by the maintainer on 2026-12-01).
7. The install folder (`HBM_PATH`) is **read-only**, never write to it.
8. **License hygiene:** BMEdit is MIT (logic may be ported with attribution). ReHitmanTools is **GPLv2**: read it for understanding only, do not port or translate its code. ReHitman contains engine-derived declarations (addresses from the exe) and has no clear license: don't use it.
9. Renders/screenshots of game data are derived from assets: keep them in the gitignored `exports/`, never commit them.
10. The `.fx` shaders inside the level ZIPs are game files too: read them for reference only, never copy them into the repo.

## Game data
- `HBM_PATH` in `.env.local` (gitignored): `C:\Program Files (x86)\Steam\steamapps\common\Hitman Blood Money`
- `GameFileSource` (`src/io/`): `DevSource` (Vite plugin `vite-plugin-gamedata.ts`, `apply: "serve"`) and `PickerSource` (`HandleSource` + `FileListSource`). `selectSource.ts` picks automatically.
- First test level: `Scenes/M00/M00_main.ZIP` (tutorial).

## Stack and conventions
- Vite + TypeScript strict + Three.js + fflate + Vitest. TS 7 (`tsc` is the Go port).
- Parsers in `src/formats/*`: `ArrayBuffer`/`DataView` only, no Node APIs.
- Tests on real files: `describe.skipIf(!process.env.HBM_PATH)`.
- `tools/inspect.ts`: CLI for tree/hexdump. Exports only to `/exports` (gitignored).
- For logic adopted/translated from MIT code: attribution in the code and in `CREDITS.md`.
- When unsure about a format: hexdump, hypothesis in `docs/FORMATS.md`, test. Don't make things up. After 3 failed attempts stop and report; record it in `docs/DEAD_ENDS.md`.
- Small commits per working piece.

## Current phase
Phase 1. Stop and report after each step.
- [x] Setup
- [x] Step 0: recon (install structure, read BMEdit, `docs/FORMATS.md`)
- [x] Step 1: read level ZIPs (CLI + viewer)
- [x] Step 2: geometry (PRM) → local glTF export (placed static geometry).
- [x] Step 3: textures (TEX + MAT, DXT via S3TC with CPU fallback, mipmaps, PALN/I8/RGBA, alpha test/blend, ZBIA → polygonOffset). U8V8 skipped. Open: fake water/fog look, lighting, normal/specular maps.
- [~] Step 4: scene (GMS/PRP, transforms). Done early: minimal PRP walk (tree + Matrix/Position), parent-chain composition, static-type filter. Still open: other properties, controllers.
- [ ] Step 5: browser viewer with level select and free fly. Milestone: tutorial textured in the browser.
