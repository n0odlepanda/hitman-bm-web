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
