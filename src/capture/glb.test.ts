import { describe, expect, it } from "vitest";
import { writeGlb } from "./glb";
import type { Mesh } from "./mesh";

const mesh: Mesh = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 1]),
  indices: new Uint32Array([0, 1, 2, 1, 3, 2]),
  colors: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5, 0.5, 0.5]),
};

function parse(bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
  const binStart = 20 + jsonLen + 8;
  return { dv, jsonLen, json, binStart, binLen: dv.getUint32(20 + jsonLen, true) };
}

describe("writeGlb", () => {
  const bytes = writeGlb(mesh);
  const { dv, jsonLen, json, binStart, binLen } = parse(bytes);

  it("is a glTF 2.0 binary whose lengths add up and whose chunks are 4-byte aligned", () => {
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe("glTF");
    expect(dv.getUint32(4, true)).toBe(2);
    expect(dv.getUint32(8, true)).toBe(bytes.length);
    expect(jsonLen % 4).toBe(0);
    expect(binLen % 4).toBe(0);
    expect(dv.getUint32(16, true)).toBe(0x4e4f534a); // JSON
    expect(dv.getUint32(20 + jsonLen + 4, true)).toBe(0x004e4942); // BIN
    expect(binStart + binLen).toBe(bytes.length);
  });
  it("describes one triangle mesh with positions, normals, colours and indices", () => {
    expect(json.asset.version).toBe("2.0");
    const prim = json.meshes[0].primitives[0];
    expect(Object.keys(prim.attributes).sort()).toEqual(["COLOR_0", "NORMAL", "POSITION"]);
    expect(json.accessors[prim.attributes.POSITION].count).toBe(4);
    expect(json.accessors[prim.attributes.POSITION].min).toEqual([0, 0, 0]);
    expect(json.accessors[prim.attributes.POSITION].max).toEqual([1, 1, 1]);
    expect(json.accessors[prim.indices].count).toBe(6);
    expect(json.accessors[prim.indices].componentType).toBe(5125);
  });
  it("stores the positions and indices exactly", () => {
    const pos = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
    const view = json.bufferViews[pos.bufferView];
    expect(dv.getFloat32(binStart + view.byteOffset + 4 * 3, true)).toBe(1);
    const idx = json.accessors[json.meshes[0].primitives[0].indices];
    const iview = json.bufferViews[idx.bufferView];
    expect(dv.getUint32(binStart + iview.byteOffset + 4 * 4, true)).toBe(3);
  });
  it("writes colours as linear values (the model's colours are sRGB, glTF expects linear)", () => {
    const col = json.accessors[json.meshes[0].primitives[0].attributes.COLOR_0];
    const view = json.bufferViews[col.bufferView];
    const at = (i: number) => dv.getFloat32(binStart + view.byteOffset + i * 4, true);
    expect(at(0)).toBeCloseTo(1, 5); // red stays 1
    expect(at(1)).toBeCloseTo(0, 5);
    expect(at(9)).toBeCloseTo(0.2140, 3); // 0.5 sRGB is 0.214 linear
  });
  it("works without colours", () => {
    const b = writeGlb({ positions: mesh.positions, indices: mesh.indices });
    expect(Object.keys(parse(b).json.meshes[0].primitives[0].attributes).sort()).toEqual(["NORMAL", "POSITION"]);
  });
  it("refuses an empty mesh", () => {
    expect(() => writeGlb({ positions: new Float32Array(0), indices: new Uint32Array(0) })).toThrow("empty_mesh");
  });
});
