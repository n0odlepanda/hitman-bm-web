import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizePath } from "../src/io/GameFileSource.ts";
import { FileListSource } from "../src/io/PickerSource.ts";

describe("normalizePath", () => {
  it("normalizes slashes and dots", () => {
    expect(normalizePath("Scenes\\M00\\./M00_main.ZIP")).toBe("Scenes/M00/M00_main.ZIP");
    expect(normalizePath("/a//b/")).toBe("a/b");
  });
});

describe("FileListSource", () => {
  const mk = (rel: string, body: string) => {
    const f = new File([body], rel.split("/").pop()!);
    Object.defineProperty(f, "webkitRelativePath", { value: rel });
    return f;
  };
  const src = new FileListSource([mk("HBM/Scenes/M00/a.zip", "abc"), mk("HBM/readme.txt", "x")]);

  it("lists dirs case-insensitively and reads files", async () => {
    expect((await src.list()).map((e) => e.name)).toEqual(["readme.txt", "Scenes"]);
    expect(await src.list("scenes/m00")).toEqual([{ name: "a.zip", path: "Scenes/M00/a.zip", isDir: false, size: 3 }]);
    expect(new TextDecoder().decode(await src.read("SCENES/M00/A.ZIP"))).toBe("abc");
  });
});

const HBM = process.env.HBM_PATH;
describe.skipIf(!HBM)("real install (HBM_PATH)", () => {
  it("has the first test level", () => {
    expect(fs.existsSync(path.join(HBM!, "Scenes", "M00", "M00_main.ZIP"))).toBe(true);
  });
});
