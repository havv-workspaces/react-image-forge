import { describe, expect, it } from "vitest";
import { writeGlb } from "../glb";
import type { Mesh } from "../mesh";
import { glbToPly, glbToPlyMesh, writeMeshPly, type PlyMesh } from "./meshPly";

/** Splits a PLY into its header lines and the binary body. */
function split(bytes: Uint8Array) {
  const text = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.length, 512)));
  const end = text.indexOf("end_header\n") + "end_header\n".length;
  return { header: text.slice(0, end).trimEnd().split("\n"), body: new DataView(bytes.buffer, bytes.byteOffset + end, bytes.byteLength - end), bodyLength: bytes.byteLength - end };
}

const tri: PlyMesh = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  indices: new Uint32Array([0, 1, 2]),
  // Linear: 1 and 0 stay as they are, 0.214 is the middle grey (0.5) of the display curve.
  colors: new Float32Array([1, 0, 0, 0, 1, 0, 0.214, 0.214, 0.214]),
};

describe("writeMeshPly", () => {
  const { header, body, bodyLength } = split(writeMeshPly(tri));

  it("is a binary little endian PLY that says what it holds", () => {
    expect(header).toEqual([
      "ply",
      "format binary_little_endian 1.0",
      "element vertex 3",
      "property float x",
      "property float y",
      "property float z",
      "property uchar red",
      "property uchar green",
      "property uchar blue",
      "element face 1",
      "property list uchar int vertex_indices",
      "end_header",
    ]);
  });

  it("has exactly the bytes the header promises: 15 per vertex, 13 per face", () => {
    expect(bodyLength).toBe(3 * 15 + 13);
  });

  it("writes positions as floats and colours as sRGB bytes", () => {
    expect([body.getFloat32(0, true), body.getFloat32(4, true), body.getFloat32(8, true)]).toEqual([0, 0, 0]);
    expect([body.getUint8(12), body.getUint8(13), body.getUint8(14)]).toEqual([255, 0, 0]);
    expect(body.getFloat32(15, true)).toBe(1); // second vertex x
    expect([body.getUint8(15 + 12), body.getUint8(15 + 13), body.getUint8(15 + 14)]).toEqual([0, 255, 0]);
    const grey = body.getUint8(30 + 12);
    expect(Math.abs(grey - 128)).toBeLessThanOrEqual(1);
  });

  it("writes each face as a count of 3 and three vertex numbers", () => {
    const at = 3 * 15;
    expect(body.getUint8(at)).toBe(3);
    expect([body.getInt32(at + 1, true), body.getInt32(at + 5, true), body.getInt32(at + 9, true)]).toEqual([0, 1, 2]);
  });

  it("leaves the colour properties out when the mesh has none", () => {
    const plain = split(writeMeshPly({ positions: tri.positions, indices: tri.indices }));
    expect(plain.header.some((l) => l.includes("red"))).toBe(false);
    expect(plain.bodyLength).toBe(3 * 12 + 13);
  });

  it("refuses numbers a PLY reader would choke on (not-a-number, infinity)", () => {
    expect(() => writeMeshPly({ positions: new Float32Array([0, 0, 0, NaN, 0, 0, 0, 1, 0]), indices: tri.indices })).toThrow("bad_glb");
    expect(() => writeMeshPly({ positions: tri.positions, indices: tri.indices, colors: new Float32Array([1, 0, 0, 0, Infinity, 0, 0, 0, 1]) })).toThrow("bad_glb");
  });

  it("refuses an empty mesh, indices that are not whole triangles, and a vertex number out of range", () => {
    expect(() => writeMeshPly({ positions: new Float32Array(), indices: new Uint32Array() })).toThrow("empty_mesh");
    expect(() => writeMeshPly({ positions: tri.positions, indices: new Uint32Array([0, 1]) })).toThrow("empty_mesh");
    expect(() => writeMeshPly({ positions: tri.positions, indices: new Uint32Array([0, 1, 3]) })).toThrow("empty_mesh");
  });
});

describe("glbToPly", () => {
  const mesh: Mesh = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 1]),
    indices: new Uint32Array([0, 1, 2, 1, 3, 2]),
    colors: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5, 0.5, 0.5]), // sRGB, as the model gives them
  };

  it("reads the mesh back out of a glb we wrote, colours turned back to linear", async () => {
    const read = await glbToPlyMesh(writeGlb(mesh));
    expect(Array.from(read.positions)).toEqual(Array.from(mesh.positions));
    expect(Array.from(read.indices)).toEqual(Array.from(mesh.indices));
    expect(read.colors?.[0]).toBeCloseTo(1, 5);
    expect(read.colors?.[12 - 3]).toBeCloseTo(0.2140, 3); // sRGB 0.5 is linear 0.214
  });

  it("gives a PLY whose colours are the original sRGB bytes", async () => {
    const { header, body } = split(await glbToPly(writeGlb(mesh)));
    expect(header).toContain("element vertex 4");
    expect(header).toContain("element face 2");
    expect([body.getUint8(12), body.getUint8(13), body.getUint8(14)]).toEqual([255, 0, 0]);
    const grey = body.getUint8(3 * 15 + 12);
    expect(Math.abs(grey - 128)).toBeLessThanOrEqual(1);
  });

  it("says the glb is not one when it is not", async () => {
    await expect(glbToPly(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow("bad_glb");
  });
});

/** Rewrites the JSON chunk of a glb (what a hostile or odd file would carry), keeping the BIN chunk. */
function rewriteJson(glb: Uint8Array, edit: (json: Record<string, any>) => void): Uint8Array {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)));
  edit(json);
  let text = JSON.stringify(json);
  while (new TextEncoder().encode(text).length % 4) text += " ";
  const jsonBytes = new TextEncoder().encode(text);
  const rest = glb.subarray(20 + jsonLen);
  const out = new Uint8Array(20 + jsonBytes.length + rest.length);
  out.set(glb.subarray(0, 20));
  out.set(jsonBytes, 20);
  out.set(rest, 20 + jsonBytes.length);
  const odv = new DataView(out.buffer);
  odv.setUint32(8, out.length, true);
  odv.setUint32(12, jsonBytes.length, true);
  return out;
}

describe("glbToPly on files that are not ours", () => {
  const mesh: Mesh = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]) };
  const ours = writeGlb(mesh);

  it("refuses a file whose accessors claim more elements than the work is allowed (before anything is allocated)", async () => {
    const huge = rewriteJson(ours, (j) => {
      j.accessors[0].count = 1_000_000_000;
    });
    await expect(glbToPly(huge)).rejects.toThrow("too_large");
  });

  it("never decodes the pictures in a file: they are dropped before the parse, the mesh still comes out", async () => {
    const withPicture = rewriteJson(ours, (j) => {
      j.images = [{ uri: "data:image/png;base64,iVBORw0KGgo=" }];
      j.textures = [{ source: 0 }];
      j.materials[0].pbrMetallicRoughness = { ...(j.materials[0].pbrMetallicRoughness ?? {}), baseColorTexture: { index: 0 } };
    });
    const { header } = split(await glbToPly(withPicture));
    expect(header).toContain("element vertex 3");
  });

  it("refuses a file that is cut short or whose chunk lengths lie", async () => {
    await expect(glbToPly(ours.subarray(0, 40))).rejects.toThrow("bad_glb");
    const lying = ours.slice();
    new DataView(lying.buffer).setUint32(12, 0x7fffffff, true);
    await expect(glbToPly(lying)).rejects.toThrow("bad_glb");
  });
});
