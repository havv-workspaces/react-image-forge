import { Vector3, type BufferGeometry, type Matrix4 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * A triangle mesh as it goes into a PLY file. Colours are linear 0..1, three per vertex, the way glTF keeps them.
 * (three's PLYExporter would write float colours here, which MeshLab and Blender do not read; this writes bytes.)
 */
export interface PlyMesh {
  positions: Float32Array;
  indices: Uint32Array;
  colors?: Float32Array;
}

const linearToSrgbByte = (c: number): number => {
  const v = c <= 0 ? 0 : c >= 1 ? 1 : c;
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
};

/** Not-a-number and infinity (a damaged accessor, a node scale that overflows) are not numbers any 3D file format can hold. */
export function assertFinite(mesh: PlyMesh): void {
  const n = mesh.positions.length;
  for (let i = 0; i < n; i++) if (!Number.isFinite(mesh.positions[i]!)) throw new Error("bad_glb");
  if (mesh.colors) for (let i = 0; i < mesh.colors.length; i++) if (!Number.isFinite(mesh.colors[i]!)) throw new Error("bad_glb");
}

/** A binary little endian PLY: float x y z, optional uchar sRGB red green blue, and faces of `uchar 3` + three `int`. */
export function writeMeshPly(mesh: PlyMesh): Uint8Array {
  const vertexCount = Math.floor(mesh.positions.length / 3);
  if (vertexCount === 0 || mesh.indices.length === 0 || mesh.indices.length % 3 !== 0) throw new Error("empty_mesh");
  for (let i = 0; i < mesh.indices.length; i++) if (mesh.indices[i]! >= vertexCount) throw new Error("empty_mesh");
  assertFinite(mesh);
  const colors = mesh.colors && mesh.colors.length >= vertexCount * 3 ? mesh.colors : undefined;
  const faceCount = mesh.indices.length / 3;
  const header =
    "ply\nformat binary_little_endian 1.0\n" +
    `element vertex ${vertexCount}\nproperty float x\nproperty float y\nproperty float z\n` +
    (colors ? "property uchar red\nproperty uchar green\nproperty uchar blue\n" : "") +
    `element face ${faceCount}\nproperty list uchar int vertex_indices\nend_header\n`;
  const head = new TextEncoder().encode(header);
  const stride = 12 + (colors ? 3 : 0);
  const out = new Uint8Array(head.length + vertexCount * stride + faceCount * 13);
  out.set(head);
  const dv = new DataView(out.buffer);
  let at = head.length;
  for (let v = 0; v < vertexCount; v++) {
    for (let a = 0; a < 3; a++) dv.setFloat32(at + a * 4, mesh.positions[v * 3 + a]!, true);
    at += 12;
    if (colors) for (let a = 0; a < 3; a++) dv.setUint8(at++, linearToSrgbByte(colors[v * 3 + a]!));
  }
  for (let f = 0; f < faceCount; f++) {
    dv.setUint8(at++, 3);
    for (let a = 0; a < 3; a++, at += 4) dv.setInt32(at, mesh.indices[f * 3 + a]!, true);
  }
  return out;
}

/** The most vertices, triangles or accessor elements a file may ask for: far above what a model of ours has (about a million). */
const MAX_ELEMENTS = 10_000_000;
const GLB_MAGIC = 0x46546c67, CHUNK_JSON = 0x4e4f534a;

/**
 * A copy of a glb that is safe to hand to GLTFLoader: the chunk lengths are checked, no accessor may claim more than
 * MAX_ELEMENTS (a sparse accessor of 2^30 elements is a few bytes in the file and gigabytes once parsed), and the
 * pictures are dropped, because a PLY has none and decoding one can take a gigabyte for a few kilobytes of file.
 */
export function sanitizeGlb(glb: Uint8Array, maxAccessor: number = MAX_ELEMENTS): Uint8Array {
  if (glb.byteLength < 28) throw new Error("bad_glb");
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (dv.getUint32(0, true) !== GLB_MAGIC || dv.getUint32(4, true) !== 2 || dv.getUint32(8, true) !== glb.byteLength) throw new Error("bad_glb");
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== CHUNK_JSON || jsonLen > glb.byteLength - 20) throw new Error("bad_glb");
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)));
  } catch {
    throw new Error("bad_glb");
  }
  for (const a of (Array.isArray(json.accessors) ? json.accessors : []) as { count?: unknown; sparse?: { count?: unknown } }[]) {
    const n = Number(a?.count ?? 0), s = Number(a?.sparse?.count ?? 0);
    if (!(n <= maxAccessor) || !(s <= maxAccessor)) throw new Error("too_large");
  }
  delete json.images;
  delete json.textures;
  delete json.samplers;
  const dropTextures = (o: unknown): void => {
    if (!o || typeof o !== "object") return;
    for (const k of Object.keys(o)) {
      if (/Texture$/.test(k)) delete (o as Record<string, unknown>)[k];
      else dropTextures((o as Record<string, unknown>)[k]);
    }
  };
  dropTextures(json.materials);
  let text = JSON.stringify(json);
  const enc = new TextEncoder();
  while (enc.encode(text).length % 4) text += " ";
  const jsonBytes = enc.encode(text);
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

/** The most a conversion will take on; the defaults are far above a model of ours (about a million vertices at most). */
export interface MeshLimits {
  maxVertices?: number;
  maxTriangles?: number;
}

/** The triangles of a glb (every mesh in it, moved to where its node puts it) and its vertex colours. */
export async function glbToPlyMesh(glb: Uint8Array, limits: MeshLimits = {}): Promise<PlyMesh> {
  const maxVertices = limits.maxVertices ?? MAX_ELEMENTS, maxTriangles = limits.maxTriangles ?? MAX_ELEMENTS;
  // A lower limit is applied to the accessor counts first, so a file over it is refused before anything is parsed or allocated.
  const safe = sanitizeGlb(glb, limits.maxVertices === undefined && limits.maxTriangles === undefined ? MAX_ELEMENTS : Math.max(maxVertices, maxTriangles * 3));
  let scene;
  try {
    scene = (await new GLTFLoader().parseAsync(safe.buffer as ArrayBuffer, "")).scene;
  } catch {
    throw new Error("bad_glb");
  }
  scene.updateMatrixWorld(true);
  const meshes: Mesh3[] = [];
  scene.traverse((o) => {
    const m = o as unknown as Mesh3;
    if (m.isMesh) meshes.push(m);
  });
  let vertexTotal = 0, indexTotal = 0, anyColor = false;
  for (const m of meshes) {
    const n = m.geometry.getAttribute("position").count;
    vertexTotal += n;
    indexTotal += m.geometry.index ? m.geometry.index.count : n;
    if (m.geometry.getAttribute("color")) anyColor = true;
  }
  if (vertexTotal > maxVertices || indexTotal > maxTriangles * 3) throw new Error("too_large");
  const positions = new Float32Array(vertexTotal * 3);
  const indices = new Uint32Array(indexTotal);
  const colors = anyColor ? new Float32Array(vertexTotal * 3).fill(1) : undefined;
  const p = new Vector3();
  let v = 0, k = 0;
  for (const m of meshes) {
    const pos = m.geometry.getAttribute("position");
    const col = m.geometry.getAttribute("color");
    const base = v;
    for (let i = 0; i < pos.count; i++, v++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      positions[v * 3] = p.x;
      positions[v * 3 + 1] = p.y;
      positions[v * 3 + 2] = p.z;
      if (col && colors) {
        colors[v * 3] = col.getX(i);
        colors[v * 3 + 1] = col.getY(i);
        colors[v * 3 + 2] = col.getZ(i);
      }
    }
    const index = m.geometry.index;
    const n = index ? index.count : pos.count;
    for (let i = 0; i < n; i++) indices[k++] = base + (index ? index.getX(i) : i);
  }
  return { positions, indices, colors };
}

interface Mesh3 {
  isMesh?: boolean;
  geometry: BufferGeometry;
  matrixWorld: Matrix4;
}

/** A glb as a PLY mesh file (see `writeMeshPly`). */
export async function glbToPly(glb: Uint8Array): Promise<Uint8Array> {
  return writeMeshPly(await glbToPlyMesh(glb));
}
