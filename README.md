# hitman-bm-web

Een eigen engine in de browser die de **originele gamebestanden van Hitman: Blood Money (PC, 2006)** inleest en de levels tekent. Zelfde model als [OpenMW](https://openmw.org/): eigen code, originele data die je zelf aanlevert.

> **Disclaimer.** Dit is een onofficieel fanproject. Het is niet verbonden aan, goedgekeurd door of gesponsord door IO Interactive of andere rechthebbenden. "Hitman" en "Hitman: Blood Money" zijn handelsmerken van hun eigenaars. Dit project bevat **geen** game-assets en verspreidt ze ook niet. Je hebt een **eigen legale kopie** van Hitman: Blood Money (PC) nodig.

## Status

Fase 1, setup en recon. De viewer vindt je installatie en telt de bestanden. Levels tekenen komt in de volgende stappen (zie [CLAUDE.md](CLAUDE.md)).

## Hoe het werkt voor spelers

1. Open de site in een Chromium-browser (Chrome, Edge).
2. Klik op **"Kies je Hitman: Blood Money-map"** en kies de installatiemap, bijvoorbeeld
   `C:\Program Files (x86)\Steam\steamapps\common\Hitman Blood Money`.
3. Alles wordt **lokaal in je browser** gelezen. Er wordt niets geüpload. De browser onthoudt de map (IndexedDB), dus je kiest hem maar één keer.

Firefox en Safari hebben geen `showDirectoryPicker`. Daar val je terug op een gewone mapkiezer (`<input webkitdirectory>`), die je bij elk bezoek opnieuw gebruikt.

## Lokaal ontwikkelen

Vereist: Node 20+ en een eigen installatie van het spel.

```powershell
npm install
```

Maak `.env.local` aan (staat in `.gitignore`):

```
HBM_PATH=C:\Program Files (x86)\Steam\steamapps\common\Hitman Blood Money
```

```powershell
npm run dev
```

In dev serveert een Vite-plugin je installatie read-only onder `/gamedata/` (alleen op `localhost`, met bescherming tegen path traversal). De viewer gebruikt die automatisch, zodat je niets hoeft te kiezen. In een productie-build bestaat die plugin niet.

Andere commando's:

| Commando | Wat |
|---|---|
| `npm test` | Vitest. Tests op echte bestanden draaien alleen als `HBM_PATH` gezet is. |
| `npm run typecheck` | TypeScript strict |
| `npm run build` | Productie-build (zonder gamedata) |
| `npm run inspect -- tree [map]` | Statistiek per extensie van (een deel van) de installatie |
| `npm run inspect -- hex <bestand> [offset] [lengte]` | Hexdump van een bestand in de installatie |

## Hoe dit gebouwd is

**Met AI.** Dit project wordt gebouwd met [Claude Code](https://claude.com/claude-code), de programmeeragent van Anthropic. De maintainer zet de richting, de regels en de mijlpalen uit, Claude schrijft code en documentatie en test die tegen de echte gamebestanden. Commits waar Claude aan meewerkte hebben een `Co-Authored-By: Claude`-regel, zodat je in de geschiedenis kunt zien wat door AI geschreven is.

**Clean room, in kleine stappen.** Er zit geen gedecompileerde of gelekte code van het origineel in. Formaten worden zo uitgezocht:

1. Lees wat de open-source community al uitzocht (zie [CREDITS.md](CREDITS.md), vooral [BMEdit](https://github.com/ReGlacier/BMEdit)).
2. Bekijk de echte bestanden met hexdumps (`npm run inspect`).
3. Schrijf de hypothese op in [docs/FORMATS.md](docs/FORMATS.md).
4. Schrijf een parser en test die tegen de lokale installatie.
5. Wat niet werkt, komt in [docs/DEAD_ENDS.md](docs/DEAD_ENDS.md), met de reden.

**Architectuur.**

```
installatiemap (van de speler)
   │
   ├── DevSource     fetch("/gamedata/…") → Vite-plugin → HBM_PATH   (alleen dev)
   └── PickerSource  showDirectoryPicker / <input webkitdirectory>  (iedereen)
   │
   ▼  GameFileSource: list(dir), read(path) → ArrayBuffer
src/formats/*   parsers, alleen ArrayBuffer/DataView, draaien in browser én Node
   │
   ▼
Three.js-viewer
```

- **Stack:** Vite, TypeScript (strict), Three.js, `fflate` voor de level-ZIP's, Vitest.
- **Parsers** gebruiken geen Node-API's, zodat dezelfde code in de browser, in de tests en in de CLI (`tools/inspect.ts`) draait.
- **Geen assets in git.** `.gitignore` blokkeert alle game-extensies, en voor elke commit wordt gecontroleerd dat er niets uit het spel gestaged is.

## Licentie en credits

Zie [CREDITS.md](CREDITS.md) voor de open-source projecten waar dit op leunt.
