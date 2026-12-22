import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { writeGlb } from "../glb";
import type { Mesh } from "../mesh";
import { glbToUsdz, writeMeshUsdz } from "./meshUsdz";
import type { PlyMesh } from "./meshPly";

const tri: PlyMesh = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  indices: new Uint32Array([0, 1, 2]),
  colors: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), // linear, as glTF keeps them
};

const text = (b: Uint8Array) => new TextDecoder().decode(b);
const usda = (z: Uint8Array) => text(unzipSync(z)["model.usda"]!);

describe("writeMeshUsdz", () => {
  const bytes = writeMeshUsdz(tri);

  it("is an uncompressed zip whose first file is model.usda and whose file data starts on a 64-byte boundary", () => {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    expect(dv.getUint16(8, true)).toBe(0); // stored, not deflated
    const nameLen = dv.getUint16(26, true), extraLen = dv.getUint16(28, true);
    expect(text(bytes.subarray(30, 30 + nameLen))).toBe("model.usda");
    expect((30 + nameLen + extraLen) % 64).toBe(0);
    expect(Object.keys(unzipSync(bytes))).toEqual(["model.usda"]);
  });

  it("says Y is up, and writes the points, the triangle and the normals", () => {
    const s = usda(bytes);
    expect(s.startsWith("#usda 1.0")).toBe(true);
    expect(s).toContain('upAxis = "Y"');
    expect(s).toContain("point3f[] points = [(0, 0, 0), (1, 0, 0), (0, 1, 0)]");
    expect(s).toContain("int[] faceVertexCounts = [3]");
    expect(s).toContain("int[] faceVertexIndices = [0, 1, 2]");
    expect(s).toContain("normal3f[] normals = [");
  });

  it("keeps the vertex colours: the surface colour is read from displayColor, not one fixed colour", () => {
    const s = usda(bytes);
    expect(s).toContain("color3f[] primvars:displayColor = [(1, 0, 0), (0, 1, 0), (0, 0, 1)]");
    expect(s).toContain('uniform token info:id = "UsdPrimvarReader_float3"');
    expect(s).toContain('string inputs:varname = "displayColor"');
    expect(s).toMatch(/color3f inputs:diffuseColor\.connect = <[^>]*ColorReader\.outputs:result>/);
  });

  it("uses a plain grey surface when the mesh has no colours", () => {
    const s = usda(writeMeshUsdz({ positions: tri.positions, indices: tri.indices }));
    expect(s).not.toContain("UsdPrimvarReader_float3");
    expect(s).toContain("color3f inputs:diffuseColor = (0.8, 0.8, 0.8)");
  });

  it("refuses an empty mesh, indices that are not whole triangles, a vertex number out of range, and a mesh too big for the text format", () => {
    expect(() => writeMeshUsdz({ positions: new Float32Array(), indices: new Uint32Array() })).toThrow("empty_mesh");
    expect(() => writeMeshUsdz({ positions: tri.positions, indices: new Uint32Array([0, 1]) })).toThrow("empty_mesh");
    expect(() => writeMeshUsdz({ positions: tri.positions, indices: new Uint32Array([0, 1, 3]) })).toThrow("empty_mesh");
    expect(() => writeMeshUsdz({ positions: new Float32Array(3 * 600_001), indices: new Uint32Array([0, 1, 2]) })).toThrow("too_large");
  });

  it("refuses numbers a USD file cannot hold (not-a-number, infinity), so the file is never one a phone cannot open", () => {
    const bad = (positions: number[], colors?: number[]) => () => writeMeshUsdz({ positions: new Float32Array(positions), indices: tri.indices, colors: colors ? new Float32Array(colors) : undefined });
    expect(bad([0, 0, 0, NaN, 0, 0, 0, 1, 0])).toThrow("bad_glb");
    expect(bad([0, 0, 0, 1, Infinity, 0, 0, 1, 0])).toThrow("bad_glb");
    expect(bad([0, 0, 0, 1, 0, 0, 0, 1, 0], [1, 0, 0, 0, NaN, 0, 0, 0, 1])).toThrow("bad_glb");
  });
});

describe("glbToUsdz", () => {
  it("turns a glb we wrote into a usdz with the same points and colours (sRGB 0.5 is linear 0.214)", async () => {
    const mesh: Mesh = { positions: tri.positions, indices: tri.indices, colors: new Float32Array([1, 0, 0, 0, 1, 0, 0.5, 0.5, 0.5]) };
    const s = usda(await glbToUsdz(writeGlb(mesh)));
    expect(s).toContain("(1, 0, 0), (0, 1, 0), (0.214");
    expect(s).toContain("point3f[] points = [(0, 0, 0), (1, 0, 0), (0, 1, 0)]");
  });

  it("applies the usdz size limit to the glb before it is parsed", async () => {
    // 3 vertices and 3 indices in the file, a limit of 2: refused on the accessor counts alone.
    const mesh: Mesh = { positions: tri.positions, indices: tri.indices };
    await expect(glbToUsdz(writeGlb(mesh), { maxVertices: 2, maxTriangles: 0 })).rejects.toThrow("too_large");
  });

  it("says the glb is not one when it is not", async () => {
    await expect(glbToUsdz(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow("bad_glb");
  });
});
