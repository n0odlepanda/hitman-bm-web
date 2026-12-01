# Dead ends

What didn't work, and why. So nobody tries it twice.

## Rendering PRM primitives without transforms (2026-12-01, step 2)

**Assumption:** static level geometry in PRM is stored in world space (common in older engines), so drawing every GMS-referenced primitive once at its stored coordinates would show the level.

**Result:** wrong. Almost all primitives are local around their own pivot (1211/1706 centres within 300 units of the origin, `Island_01` included). The viewer showed a tangle of all objects stacked at the origin, inside the sky dome.

**Consequence:** the level only becomes recognisable with per-entity transforms (rotation matrix + position) from PRP. That pulls part of step 4 forward. The decoding itself is fine: every mesh decodes into finite, sane triangles.

**Resolved** the same day: PRP transforms composed along the PRP object tree (FORMATS.md §6).

## Choosing the matrix convention visually / with billboards (2026-12-01)

- **Side-by-side overview renders** of the four candidate conventions looked practically identical, because most big objects are unrotated.
- **"Far backdrop billboards face the level centre"** gave no clear winner (mean |cos| 0.53–0.65). Backdrop quads evidently don't all face the centre.
- **What worked:** counting vertex positions shared between different objects (seams between modular pieces). See FORMATS.md §6.


## Step 3 (textures), 2026-12-01

- **RGBA as B, G, R, A** (the usual D3D A8R8G8B8 layout): wood textures came out blue. The bytes are R, G, B, A.
- **Fixing back-face culling by reversing the index order:** culling looked right, but every sign read mirrored. The real cause is handedness: Glacier is left-handed. One Z mirror on the world matrices fixes both text and winding. The index flip was removed.
- **Filtering `<Mxx>_MAP.zip` groups as "the 2D map":** true in M00, but in M02/M03 that group holds the whole level (placed objects dropped to ~500). Replaced by filtering `Screens/` materials.
- **Hiding `AlwaysInShadowMaterialNNN` materials by name** (because the green debug ones had that name): 603 of the 634 such materials on M00 have real textures. Only the `_TEST/` diffuse texture is a reliable helper marker.
- **Not done yet:** fake water and fog planes (`WATERfake_m00`, TRANS) render as bright white, and the sky looks washed out. Their look depends on the WaterSurface/Glow shaders and on lighting we don't emulate yet.