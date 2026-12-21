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

/** A binary little endian PLY: float x y z, optional uchar sRGB red green blue, and faces of `uchar 3` + three `int`. */
export function writeMeshPly(mesh: PlyMesh): Uint8Array {
  const vertexCount = Math.floor(mesh.positions.length / 3);
  if (vertexCount === 0 || mesh.indices.length === 0 || mesh.indices.length % 3 !== 0) throw new Error("empty_mesh");
  for (let i = 0; i < mesh.indices.length; i++) if (mesh.indices[i]! >= vertexCount) throw new Error("empty_mesh");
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

/** The triangles of a glb (every mesh in it, moved to where its node puts it) and its vertex colours. */
export async function glbToPlyMesh(glb: Uint8Array): Promise<PlyMesh> {
  let scene;
  try {
    const copy = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer;
    scene = (await new GLTFLoader().parseAsync(copy, "")).scene;
  } catch {
    throw new Error("bad_glb");
  }
  scene.updateMatrixWorld(true);
  const positions: number[] = [];
  const indices: number[] = [];
  const colors: number[] = [];
  let anyColor = false;
  const p = new Vector3();
  scene.traverse((o) => {
    const mesh = o as unknown as { isMesh?: boolean; geometry: BufferGeometry; matrixWorld: Matrix4 };
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute("position");
    const col = mesh.geometry.getAttribute("color");
    const base = positions.length / 3;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      positions.push(p.x, p.y, p.z);
      if (col) colors.push(col.getX(i), col.getY(i), col.getZ(i));
      else colors.push(1, 1, 1);
    }
    if (col) anyColor = true;
    const index = mesh.geometry.index;
    const n = index ? index.count : pos.count;
    for (let i = 0; i < n; i++) indices.push(base + (index ? index.getX(i) : i));
  });
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices), colors: anyColor ? Float32Array.from(colors) : undefined };
}

/** A glb as a PLY mesh file (see `writeMeshPly`). */
export async function glbToPly(glb: Uint8Array): Promise<Uint8Array> {
  return writeMeshPly(await glbToPlyMesh(glb));
}
