/**
 * GMS type ids -> Glacier class names, for the classes that carry a primitive.
 * Source: BMEdit type database (Assets/TypesRegistry.json, https://github.com/ReGlacier/BMEdit, MIT).
 * Only the subset we use is copied here.
 */
export const TYPE_NAMES: Record<number, string> = {
  0x100001: "ZGROUP",
  0x100021: "ZROOM",
  0x10003f: "ZBackdrop",
  0x100462: "ZLaserAim",
  0x200002: "ZSTDOBJ",
  0x200006: "ZLNKOBJ",
  0x20001c: "ZBOUND",
  0x200027: "ZIKLNKOBJ",
  0x2000e5: "ZParticleTemplate",
  0x2000f6: "ZCloth",
  0x200110: "ZSHADOWMESHOBJ",
  0x2003e8: "ZHitman3",
  0x2003e9: "ZHM3Actor",
  0x20041d: "ZFiberWire",
  0x200435: "ZHM3HitmanMovementGuide",
  0x200441: "CMapIconDraw",
  0x200447: "ZHM3ClothBundle",
  0x200449: "ZHM3Boid",
  0x200455: "ZHM3AccessoryGeom",
  0x80000d: "ZENVIRONMENT",
  0x800020: "ZSPOTLIGHTSQUARE",
  0x800023: "ZSPOTLIGHT",
  0x800024: "ZOMNILIGHT",
  0x8000f2: "ZGateLightSpotSquare",
  0x8000f5: "ZGateLightOmni",
  0x8000f9: "ZGateLightSpot",
};

/** Visible static level geometry (no bounds, light volumes, helpers, characters, particles). */
export const STATIC_GEOMETRY_TYPES = new Set([0x200002 /* ZSTDOBJ */, 0x200006 /* ZLNKOBJ */, 0x200027 /* ZIKLNKOBJ */]);

export const typeName = (id: number): string => TYPE_NAMES[id] ?? `0x${id.toString(16)}`;
