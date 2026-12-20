import { computeNormals, type Mesh } from "./mesh";

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const FLOAT = 5126, UINT = 5125, ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;

/** The model's colours are sRGB; glTF vertex colours are linear, and viewers apply the display curve themselves. */
const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** A binary glTF 2.0 file: positions, normals, optional vertex colours, triangle indices, one plain material. */
export function writeGlb(mesh: Mesh): Uint8Array {
  const vertexCount = mesh.positions.length / 3;
  if (vertexCount === 0 || mesh.indices.length === 0) throw new Error("empty_mesh");
  const normals = computeNormals(mesh);
  const colors = mesh.colors ? Float32Array.from(mesh.colors, srgbToLinear) : undefined;

  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < mesh.positions.length; v += 3)
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, mesh.positions[v + a]!);
      hi[a] = Math.max(hi[a]!, mesh.positions[v + a]!);
    }

  const arrays: { data: Float32Array | Uint32Array; target: number }[] = [
    { data: mesh.positions, target: ARRAY_BUFFER },
    { data: normals, target: ARRAY_BUFFER },
    ...(colors ? [{ data: colors, target: ARRAY_BUFFER }] : []),
    { data: mesh.indices, target: ELEMENT_ARRAY_BUFFER },
  ];
  const bufferViews = [], offsets: number[] = [];
  let bin = 0;
  for (const a of arrays) {
    offsets.push(bin);
    bufferViews.push({ buffer: 0, byteOffset: bin, byteLength: a.data.byteLength, target: a.target });
    bin += a.data.byteLength; // every array is 4-byte values, so every view starts 4-byte aligned
  }

  const attributes: Record<string, number> = { POSITION: 0, NORMAL: 1, ...(colors ? { COLOR_0: 2 } : {}) };
  const accessors: object[] = [
    { bufferView: 0, componentType: FLOAT, count: vertexCount, type: "VEC3", min: lo, max: hi },
    { bufferView: 1, componentType: FLOAT, count: vertexCount, type: "VEC3" },
    ...(colors ? [{ bufferView: 2, componentType: FLOAT, count: vertexCount, type: "VEC3" }] : []),
    { bufferView: arrays.length - 1, componentType: UINT, count: mesh.indices.length, type: "SCALAR" },
  ];
  const json = {
    asset: { version: "2.0", generator: "image-forge 3D Capture" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes, indices: accessors.length - 1, material: 0, mode: 4 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.9 } }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: bin }],
  };

  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (jsonBytes.length % 4)) % 4;
  if (pad) {
    const padded = new Uint8Array(jsonBytes.length + pad).fill(0x20); // spaces
    padded.set(jsonBytes);
    jsonBytes = padded;
  }
  const total = 12 + 8 + jsonBytes.length + 8 + bin;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length, true);
  dv.setUint32(16, CHUNK_JSON, true);
  out.set(jsonBytes, 20);
  const binHeader = 20 + jsonBytes.length;
  dv.setUint32(binHeader, bin, true);
  dv.setUint32(binHeader + 4, CHUNK_BIN, true);
  const binStart = binHeader + 8;
  arrays.forEach((a, i) => out.set(new Uint8Array(a.data.buffer, a.data.byteOffset, a.data.byteLength), binStart + offsets[i]!));
  return out;
}
