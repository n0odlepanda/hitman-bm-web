# Project: Hitman: Blood Money in de browser (fan-recreatie)

## Doel
Bouw een eigen engine in de browser die de **originele gamebestanden van Hitman: Blood Money (PC, 2006, Glacier 1-engine)** inleest en de levels tekent, met later 47, NPC's en uiteindelijk een speelbare missie.

Dit is **geen** port van de originele code. Het is een clean recreatie in het model van OpenMW (Morrowind): eigen engine en originele data, die de speler zelf aanlevert.

## Harde regels (nooit breken)
1. **Geen game-assets in de repo of op een server.** Geen textures, modellen, levels, audio of geëxtraheerde bestanden. Zet `.gitignore`-regels voor alles wat uit de game komt (`/gamedata`, `*.ZIP`, `*.PRM`, `*.TEX`, `*.GMS`, `*.PRP`, `*.BUF`, `*.ANM`, `*.SND`, export-mappen).
2. **De speler laadt zijn eigen installatie in.** Gebruik in de browser de File System Access API (`showDirectoryPicker`) met fallback `<input type="file" webkitdirectory>`. Alles wordt lokaal in de browser geparsed, er wordt niets geüpload.
3. **Geen gedecompileerde code van de originele .exe in de repo.** Ghidra en andere tools mogen alleen als referentie dienen om gedrag of formaten te begrijpen. Schrijf alles zelf.
4. **Geen gelekte broncode gebruiken.**
5. README bevat een disclaimer: onofficieel fanproject, niet verbonden aan IO Interactive, je hebt een eigen legale kopie nodig.
6. Commits **zonder** `Co-Authored-By`-regel.

## Referenties (open source, lees ze, kopieer niet blind)
- https://github.com/ReGlacier/BMEdit: Blood Money level editor (C++/Qt6, MIT). **Primaire bron** voor hoe levelbestanden ingelezen worden.
- https://github.com/ReGlacier/HBM_GMSTool: GMS scene decompiler/compiler (Python)
- https://github.com/ReGlacier/HBM_PRPTool: PRP-formaat (Python)
- https://github.com/ReGlacier/ReHitman en `ReHitmanTools`: reverse engineering van de Glacier 1-engine
- Respecteer de licenties. Bij overgenomen of vertaalde logica uit MIT-code: bronvermelding in de code en in `CREDITS.md`.

## Game-installatie (bevestigd)
- Pad: `C:\Program Files (x86)\Steam\steamapps\common\Hitman Blood Money\` (4,2 GB)
- Alleen **lezen** in deze map, nooit schrijven.
- Wat al bekend is van een eerste scan:
  - `Scenes/<missie>/` (hideout, M00–M13) bevat per scene een `.ZIP` + `.WHD` + `.WAV` (68 van elk)
  - De **`.ZIP`'s zijn gewone zip-archieven** (deflate, methode 8), dus leesbaar met `fflate` in de browser. Je hoeft geen eigen container-parser te schrijven
  - Inhoud van `Scenes/M00/M00_main.ZIP`: `.PRM` (16,7 MB, vermoedelijk geometrie), `.TEX` (97 MB, textures), `.GMS` (scene), `.PRP` (properties), `.BUF`, `.MAT` (materialen), `.ANM` (animaties), `.LOC`, `.SND`, `.OCT` (vermoedelijk octree/collision), `.SGP`, `.RMC`, `.RMI`, `.ZGF`, `.SUP`, `.SGD`, plus XML (menu, money, notoriety) en **HLSL-shaders in `Shaders/PC/FX/*.fx`**, handig als referentie voor de materialen
  - `pc_eng.str` (1,9 GB) in de root: onbekend, waarschijnlijk gestreamde data of audio. Onderzoeken in stap 0
  - `Movies/` bevat Bink-video's (`.bik`), negeren
- Gebruik `Scenes/M00/M00_main.ZIP` als eerste testlevel.

## Gamedata laden (dev vs. publiek)
Bouw één interface `GameFileSource` (`list(dir)`, `read(path): Promise<ArrayBuffer>`) met twee implementaties:
- **DevSource:** `fetch("/gamedata/<pad>")`. Een Vite-plugin (`apply: "serve"`, dus alleen in dev) serveert die bestanden rechtstreeks uit `process.env.HBM_PATH` (gezet in `.env.local`, dat in `.gitignore` staat). Bescherm tegen path traversal (`../`). Zo test de developer zonder iets te kiezen of te uploaden.
- **PickerSource:** de map die de speler kiest via `showDirectoryPicker()`. Bewaar de handle in IndexedDB zodat hij maar één keer moet kiezen. Fallback: `<input webkitdirectory>`.
- Kies automatisch: is er in dev een `/gamedata` beschikbaar, gebruik dan DevSource, anders PickerSource.
- Er komt nooit een private repo met assets, en ook geen assets in de build.

## Stack
- Vite + TypeScript (strict) + Three.js
- Parsers als losse, testbare modules (`src/formats/*`) die zowel in de browser als in Node draaien (alleen `ArrayBuffer`/`DataView`, geen Node-API's in de parsers)
- Een kleine Node CLI (`tools/inspect.ts`) om bestanden van de echte install te dumpen tijdens het reverse-engineeren
- Vitest voor parser-tests. De tests draaien op de lokale install via een env-var `HBM_PATH` en worden overgeslagen als die er niet is (CI heeft geen gamebestanden)

## Setup: doe dit eerst, helemaal zelf
1. `git init` in de huidige map (als dat nog niet gebeurd is). Branch `main`.
2. Scaffold Vite + TypeScript (strict) + Three.js + Vitest. Projectnaam `hitman-bm-web`.
3. `.gitignore`: node_modules, dist, `.env*.local`, `/gamedata`, `/exports`, en alle game-extensies uit de harde regels.
4. Schrijf `.env.local` met `HBM_PATH=C:\Program Files (x86)\Steam\steamapps\common\Hitman Blood Money` en check dat `Scenes/M00/M00_main.ZIP` bestaat.
5. Maak `README.md` (projectuitleg, disclaimer, hoe je het lokaal draait met `HBM_PATH`), `CLAUDE.md`, `CREDITS.md`, `docs/FORMATS.md` en `docs/DEAD_ENDS.md`.
6. Bouw de `GameFileSource` en de Vite dev-plugin (zie hierboven) en een lege viewer-pagina die laat zien welke bron actief is en hoeveel bestanden hij ziet.
7. Check vóór de eerste commit met `git status` dat er geen enkel gamebestand gestaged is. Commit dan: `chore: project setup`.
8. **GitHub-repo:** als `gh` geïnstalleerd en ingelogd is, maak de repo aan met `gh repo create hitman-bm-web --private --source=. --push`. Begin **private**; public maken gebeurt later, op mijn vraag. Is `gh` er niet, zeg dan hoe ik hem installeer en ga verder zonder.
9. Rapporteer kort wat er gedaan is en ga dan door met stap 0.

## Fase 1: werk in deze volgorde, stop na elke stap en rapporteer

**Stap 0: Recon**
- Lijst de mappenstructuur en bestandstypes van de install (extensies, aantallen, groottes). Kies één klein level, bij voorkeur de tutorial *Death of a Showman*.
- Lees BMEdit door en schrijf `docs/FORMATS.md`: per bestandstype wat het bevat, de bekende structuur, welk BMEdit-bestand het parset, en open vragen.

**Stap 1: Archief en container**
- Level-ZIP's lezen met `fflate`. Lijst alle entries via de CLI en in de viewer.

**Stap 2: Geometrie**
- Parser voor de geometrie (vertices, indices, submeshes). Export naar glTF via de CLI, alleen lokaal in een ge-gitignorede map, om te checken in een viewer.

**Stap 3: Textures**
- Texture-parser (formaten, DXT-compressie, mipmaps) → Three.js `CompressedTexture` of `DataTexture`.

**Stap 4: Scene**
- Plaatsing en transformaties van objecten in het level (GMS/PRP) → volledige scene opbouwen.

**Stap 5: Browser-viewer**
- Startscherm: "Kies je Hitman: Blood Money-map" → levelkeuze → vrij rondvliegen (WASD + muis, FPS-teller).
- **Mijlpaal:** het tutorial-level herkenbaar en getextured in de browser.

## Werkwijze
- Maak eerst `CLAUDE.md` met dit doel, de harde regels en de huidige fase, en hou die bij.
- Hou `docs/FORMATS.md` en een `docs/DEAD_ENDS.md` bij (wat niet werkte, en waarom).
- Kleine commits per werkend stukje. Test elke parser tegen de echte bestanden voor je verder gaat.
- Bij twijfel over een formaat: hexdump bekijken, de hypothese in FORMATS.md zetten, testen. Geen dingen verzinnen.
- Werkt iets na 3 pogingen niet: stoppen en rapporteren met wat je geprobeerd hebt.

Begin met de **setup**, doe daarna **stap 0** en stop dan.
