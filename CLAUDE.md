# CLAUDE.md

## Doel
Browser-engine die de originele bestanden van **Hitman: Blood Money (PC, 2006, Glacier 1)** inleest en levels tekent. Later 47, NPC's, een speelbare missie. Clean recreatie zoals OpenMW: eigen code, originele data van de speler.

## Harde regels (nooit breken)
1. **Geen game-assets in de repo of op een server.** Ook geen geëxtraheerde bestanden. `.gitignore` dekt `/gamedata`, `/exports`, `*.ZIP`, `*.PRM`, `*.TEX`, `*.GMS`, `*.PRP`, `*.BUF`, `*.ANM`, `*.SND` enz. Draai `git status` voor elke commit en check dat er niets uit het spel gestaged is.
2. **De speler levert zijn eigen installatie.** `showDirectoryPicker` (handle in IndexedDB) met fallback `<input webkitdirectory>`. Alles lokaal, niets uploaden.
3. **Geen gedecompileerde code van de .exe.** Ghidra e.d. alleen als referentie om gedrag te begrijpen. Alles zelf schrijven.
4. **Geen gelekte broncode.**
5. README houdt de disclaimer (onofficieel, niet verbonden aan IOI, eigen legale kopie nodig).
6. Commits **mogen** een `Co-Authored-By: Claude`-regel hebben (toegestaan door de maintainer op 2026-12-01).
7. De installatiemap (`HBM_PATH`) alleen **lezen**, nooit schrijven.

## Gamedata
- `HBM_PATH` in `.env.local` (gitignored): `C:\Program Files (x86)\Steam\steamapps\common\Hitman Blood Money`
- `GameFileSource` (`src/io/`): `DevSource` (Vite-plugin `vite-plugin-gamedata.ts`, `apply: "serve"`) en `PickerSource` (`HandleSource` + `FileListSource`). `selectSource.ts` kiest automatisch.
- Eerste testlevel: `Scenes/M00/M00_main.ZIP` (tutorial).

## Stack en conventies
- Vite + TypeScript strict + Three.js + fflate + Vitest. TS 7 (`tsc` = Go-port).
- Parsers in `src/formats/*`: alleen `ArrayBuffer`/`DataView`, geen Node-API's.
- Tests op echte bestanden: `describe.skipIf(!process.env.HBM_PATH)`.
- `tools/inspect.ts`: CLI voor tree/hexdump. Exports alleen naar `/exports` (gitignored).
- Bij overgenomen/vertaalde logica uit MIT-code: bronvermelding in de code én in `CREDITS.md`.
- Bij twijfel over een formaat: hexdump, hypothese in `docs/FORMATS.md`, testen. Niets verzinnen. Na 3 mislukte pogingen stoppen en rapporteren; noteer in `docs/DEAD_ENDS.md`.
- Kleine commits per werkend stukje.

## Huidige fase
Fase 1. Na elke stap stoppen en rapporteren.
- [x] Setup
- [ ] Stap 0: recon (install-structuur, BMEdit lezen, `docs/FORMATS.md`)
- [ ] Stap 1: level-ZIP's lezen (CLI + viewer)
- [ ] Stap 2: geometrie (PRM?) → glTF-export lokaal
- [ ] Stap 3: textures (TEX, DXT, mipmaps)
- [ ] Stap 4: scene (GMS/PRP, transforms)
- [ ] Stap 5: browser-viewer met levelkeuze en vrij vliegen. Mijlpaal: tutorial getextured in de browser.
