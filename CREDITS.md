# Credits

This project contains no code or assets from IO Interactive. It builds on the work of the open-source community around the Glacier 1 engine. Where logic from these projects is adopted or translated, it is listed below and noted in a comment at the relevant code.

| Project | License | Used for |
|---|---|---|
| [ReGlacier/BMEdit](https://github.com/ReGlacier/BMEdit) | MIT | PRM container (header + chunk table) and GMS header/entity table layout (`src/formats/prm.ts`, `src/formats/gms.ts`). PRP header, token table, opcode values and operand sizes, ZDefines layout and object visit order (`src/formats/prp.ts`). **Type database** (`Assets/TypesRegistry.json`, `Assets/g1/ZGEOM.json`, `ZMatrix33F.json`): ZGEOM property order and the type id → class name subset in `src/formats/types.ts`. Attributed in the code. |
| [ReGlacier/HBM_GMSTool](https://github.com/ReGlacier/HBM_GMSTool) | see repo | Reference for the GMS format (nothing adopted yet) |
| [ReGlacier/HBM_PRPTool](https://github.com/ReGlacier/HBM_PRPTool) | see repo | Reference for the PRP format (nothing adopted yet) |
| [ReGlacier/ReHitman](https://github.com/ReGlacier/ReHitman) | see repo | Background on the Glacier 1 engine |
| [ReGlacier/ReHitmanTools](https://github.com/ReGlacier/ReHitmanTools) | GPLv2 | Read-only reference: TEX entry-header field order. No code ported; `src/formats/tex.ts` is our own and was verified against the files. |

Libraries: [three.js](https://threejs.org/) (MIT), [fflate](https://github.com/101arrowz/fflate) (MIT), [Vite](https://vite.dev/) (MIT), [Vitest](https://vitest.dev/) (MIT).
