import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findAsset, listZip } from "../src/formats/zip.ts";
import { loadLevelGeometry, referencedPrimitives } from "../src/formats/level.ts";
import { flattenPrimitive } from "../src/formats/mesh.ts";
import { writeGlb } from "../src/formats/glb.ts";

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

  it("decodes a known primitive (ship02)", () => {
    const p = level.prm.primitive(2723);
    expect(p.meshes).toHaveLength(1);
    expect(p.meshes[0]!.parts[0]).toMatchObject({ vertexCount: 4, vertexChunk: 2718, indexChunk: 303, stride: 40 });
    expect([...p.meshes[0]!.parts[0]!.indices]).toEqual([0, 1, 2, 1, 3, 2]);
  });
});
