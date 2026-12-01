# Dead ends

What didn't work, and why. So nobody tries it twice.

## Rendering PRM primitives without transforms (2026-12-01, step 2)

**Assumption:** static level geometry in PRM is stored in world space (common in older engines), so drawing every GMS-referenced primitive once at its stored coordinates would show the level.

**Result:** wrong. Almost all primitives are local around their own pivot (1211/1706 centres within 300 units of the origin, `Island_01` included). The viewer showed a tangle of all objects stacked at the origin, inside the sky dome.

**Consequence:** the level only becomes recognisable with per-entity transforms (rotation matrix + position) from PRP. That pulls part of step 4 forward. The decoding itself is fine: every mesh decodes into finite, sane triangles.
