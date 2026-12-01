import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findAsset, listZip } from "../src/formats/zip.ts";
import { loadLevelGeometry, referencedPrimitives } from "../src/formats/level.ts";
import { flattenPrimitive } from "../src/formats/mesh.ts";
import { writeGlb } from "../src/formats/glb.ts";
import { localMatrix, placements, worldMatrices } from "../src/formats/scene.ts";
import { STATIC_GEOMETRY_TYPES } from "../src/formats/types.ts";
import { decodeDxt, decodeMip } from "../src/formats/tex.ts";
import { isHelperMaterial, LEFT_TO_RIGHT_HANDED } from "../src/formats/scene.ts";

const det3 = (m: Float32Array) =>
  m[0]! * (m[5]! * m[10]! - m[9]! * m[6]!) - m[4]! * (m[1]! * m[10]! - m[9]! * m[2]!) + m[8]! * (m[1]! * m[6]! - m[5]! * m[2]!);

describe("scene transforms", () => {
  it("maps the stored rest matrix [0,0,1,0,1,0,1,0,0] to identity", () => {
    const m = localMatrix(new Float32Array([0, 0, 1, 0, 1, 0, 1, 0, 0]), [1, 2, 3], "swapCols");
    expect([...m]).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1]);
  });
});

describe("DXT decoder", () => {
  it("decodes a DXT1 block with opaque and 1-bit transparent texels", () => {
    // c0 = pure red (0xF800), c1 = pure blue (0x001F); c0 > c1 -> 4-colour mode, all texels index 0
    const opaque = new Uint8Array([0x00, 0xf8, 0x1f, 0x00, 0, 0, 0, 0]);
    const px = decodeDxt(opaque, 4, 4, "DXT1");
    expect([...px.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    // c0 <= c1 -> 3-colour mode; index 3 = transparent black
    const punch = new Uint8Array([0x1f, 0x00, 0x00, 0xf8, 0xff, 0xff, 0xff, 0xff]);
    expect(decodeDxt(punch, 4, 4, "DXT1")[3]).toBe(0);
  });

  it("decodes DXT3 explicit alpha", () => {
    const block = new Uint8Array(16);
    block[0] = 0x0f; // texel 0 alpha = 15 -> 255, texel 1 alpha = 0
    block.set([0x00, 0xf8, 0x00, 0xf8], 8);
    const px = decodeDxt(block, 4, 4, "DXT3");
    expect(px[3]).toBe(255);
    expect(px[7]).toBe(0);
  });
});

describe("helper materials", () => {
  it("filters engine helpers, UI and debug textures only", () => {
    expect(isHelperMaterial("_Glacier/WorldColi/WC_010_Default")).toBe(true);
    expect(isHelperMaterial("Screens/InGameMap/Map_Doors")).toBe(true);
    expect(isHelperMaterial("AlwaysInShadowMaterial109", "_TEST/Worldcoli")).toBe(true);
    expect(isHelperMaterial("AlwaysInShadowMaterial200", "BasicSurface/Wood/Wood_59")).toBe(false);
    expect(isHelperMaterial("BasicSurface/Wood/M00/Wood_M00_59a")).toBe(false);
  });
});

describe("writeGlb", () => {
  it("writes a valid GLB header", () => {
    const glb = writeGlb([{ name: "tri", positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]) }]);
    const v = new DataView(glb.buffer);
    expect(v.getUint32(0, true)).toBe(0x46546c67);
    expect(v.getUint32(8, true)).toBe(glb.byteLength);
  });
});

const HBM = process.env.HBM_PATH;
describe.skipIf(!HBM)("M00_main (real install)", () => {
  const zip = HBM ? new Uint8Array(fs.readFileSync(path.join(HBM, "Scenes", "M00", "M00_main.ZIP"))) : new Uint8Array();

  it("lists the scene ZIP", () => {
    const entries = listZip(zip);
    expect(entries.length).toBe(57);
    expect(findAsset(entries, "PRM")?.size).toBe(16770464);
    expect(findAsset(entries, "gms")?.name).toBe("Scenes/M00/M00_main.GMS");
  });

  const level = HBM ? loadLevelGeometry(zip) : undefined!;

  it("parses PRM and GMS", () => {
    expect(level.prm.count).toBe(22351);
    expect(level.entities.length).toBe(7864);
    expect(level.entities[1]).toMatchObject({ name: "ship02", primitive: 2723 });
  });

  it("decodes every GMS-referenced primitive into sane triangles", () => {
    const ids = referencedPrimitives(level);
    expect(ids.length).toBe(1726);
    let tris = 0;
    for (const id of ids) {
      const p = level.prm.primitive(id);
      const { positions, indices } = flattenPrimitive(p);
      tris += indices.length / 3;
      for (const x of positions) expect(Number.isFinite(x) && Math.abs(x) < 1e6).toBe(true);
    }
    expect(tris).toBeGreaterThan(250_000);
  });

  it("walks the PRP object tree in GMS order", () => {
    expect(level.prp.objects.length).toBe(level.entities.length + 1); // + implicit ROOT
    expect(level.prp.objects[0]!.parent).toBe(-1);
    expect(level.prp.objects.every((o) => o.transform)).toBe(true);
    // ship02 is GMS entity 1 -> PRP object 2, child of M00__Backdrop (object 1)
    expect(level.prp.objects[2]!.parent).toBe(1);
    expect(level.prp.objects[2]!.transform!.position[0]).toBeCloseTo(-47045.3, 0);
  });

  it("composes proper world rotations", () => {
    const world = worldMatrices(level.prp);
    const bad = world.filter((m) => Math.abs(det3(m) - 1) > 0.05).length;
    expect(bad).toBeLessThanOrEqual(6); // 6 objects store a degenerate/scaled matrix
  });

  it("places static level geometry", () => {
    const pl = placements(level.entities, level.prp, { levelOnly: true, types: STATIC_GEOMETRY_TYPES });
    expect(pl.length).toBeGreaterThan(3500);
    // The world is Y-up: most objects keep their local Y on world +Y.
    const upright = pl.filter((p) => p.world[5]! > 0.98).length;
    expect(upright / pl.length).toBeGreaterThan(0.8);
  });

  it("reads TEX entries and decodes every non-U8V8 format", () => {
    expect(level.tex.ids().length).toBe(1111);
    const wood = level.tex.get(173)!;
    expect(wood).toMatchObject({ id: 173, name: "BasicSurface/Wood/Wood_59", format: "RGBA", width: 256, height: 128 });
    expect(wood.mips).toHaveLength(8);
    expect(wood.mips[0]!.data.length).toBe(256 * 128 * 4);
    const formats = new Map<string, number>();
    for (const id of level.tex.ids()) {
      const e = level.tex.get(id)!;
      const px = decodeMip(e, e.mips[e.mips.length - 1]!);
      formats.set(e.format, (formats.get(e.format) ?? 0) + 1);
      if (e.format !== "U8V8") expect(px, `${id} ${e.format}`).not.toBeNull();
    }
    expect(formats.get("DXT1")).toBe(493);
  });

  it("reads MAT materials with texture slots and render state", () => {
    const wood = level.mat.get(849)!;
    expect(wood.name).toBe("BasicSurface/Wood/M00/Wood_M00_59a");
    expect(wood.textures.mapDiffuse).toMatchObject({ id: 173, tileU: "TILED" });
    expect(wood.renderState).toMatchObject({ blend: false, alphaTest: false, cull: "DontCare" });
    const backdrop = level.mat.get(646)!;
    expect(backdrop.renderState).toMatchObject({ blend: true, blendMode: "TRANS_ON_OPAQUE", opacity: 1 });
    const glow = level.mat.get(906)!;
    expect(glow.renderState).toMatchObject({ blendMode: "ADD", cull: "TwoSided", zBias: 5 });
    // ship02's only mesh uses material 646
    expect(level.prm.primitive(2723).meshes[0]!.material).toBe(646);
  });

  it("decodes UVs for stride 40 and 36 vertices", () => {
    let withUv = 0;
    for (const id of referencedPrimitives(level))
      for (const m of level.prm.primitive(id).meshes)
        for (const part of m.parts) {
          if (part.stride === 16) expect(part.uvs).toBeNull();
          else {
            withUv++;
            expect(part.uvs!.every((x) => Number.isFinite(x) && Math.abs(x) < 1e4)).toBe(true);
          }
        }
    expect(withUv).toBeGreaterThan(3800);
  });

  it("places geometry in right-handed viewer space", () => {
    expect(LEFT_TO_RIGHT_HANDED[10]).toBe(-1);
    const pl = placements(level.entities, level.prp, { levelOnly: true, types: STATIC_GEOMETRY_TYPES });
    // mirror applied: every placement has det -1 (proper rotation x mirror)
    const neg = pl.filter((p) => det3(p.world) < 0).length;
    expect(neg / pl.length).toBeGreaterThan(0.99);
  });

  it("decodes a known primitive (ship02)", () => {
    const p = level.prm.primitive(2723);
    expect(p.meshes).toHaveLength(1);
    expect(p.meshes[0]!.parts[0]).toMatchObject({ vertexCount: 4, vertexChunk: 2718, indexChunk: 303, stride: 40 });
    expect([...p.meshes[0]!.parts[0]!.indices]).toEqual([0, 1, 2, 1, 3, 2]);
  });
});
