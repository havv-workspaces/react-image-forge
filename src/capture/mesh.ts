// What is done to the surface before it is saved: drop floating specks, turn it the right way up, stand it on the
// ground at a known size, and work out the normals.

export interface Mesh {
  positions: Float32Array;
  indices: Uint32Array;
  /** sRGB 0..1, three per vertex (as the model gives them). */
  colors?: Float32Array;
}

/** Groups the faces into connected parts (faces that share a vertex): the face count of each part, and the part a vertex is in. */
function labelParts(mesh: Mesh): { find: (v: number) => number; facesOf: Map<number, number> } {
  const vertexCount = mesh.positions.length / 3;
  const faceCount = mesh.indices.length / 3;
  const parent = new Int32Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  for (let f = 0; f < faceCount; f++) {
    const a = find(mesh.indices[f * 3]!), b = find(mesh.indices[f * 3 + 1]!), c = find(mesh.indices[f * 3 + 2]!);
    parent[b] = a;
    parent[find(c)] = find(a);
  }
  const facesOf = new Map<number, number>();
  for (let f = 0; f < faceCount; f++) {
    const root = find(mesh.indices[f * 3]!);
    facesOf.set(root, (facesOf.get(root) ?? 0) + 1);
  }
  return { find, facesOf };
}

/** How many separate pieces the mesh has. */
export function countParts(mesh: Mesh): number {
  return labelParts(mesh).facesOf.size;
}

/** Keeps the connected parts that have at least `minFraction` of the faces of the largest part. */
export function removeSmallParts(mesh: Mesh, minFraction: number): Mesh {
  const vertexCount = mesh.positions.length / 3;
  const faceCount = mesh.indices.length / 3;
  if (faceCount === 0) return mesh;
  const { find, facesOf } = labelParts(mesh);
  const largest = Math.max(...facesOf.values());
  const keepRoot = (r: number) => facesOf.get(r)! >= minFraction * largest;

  const remap = new Int32Array(vertexCount).fill(-1);
  let kept = 0;
  const indices: number[] = [];
  for (let f = 0; f < faceCount; f++) {
    if (!keepRoot(find(mesh.indices[f * 3]!))) continue;
    for (let e = 0; e < 3; e++) {
      const old = mesh.indices[f * 3 + e]!;
      if (remap[old] < 0) remap[old] = kept++;
      indices.push(remap[old]!);
    }
  }
  const positions = new Float32Array(kept * 3);
  const colors = mesh.colors ? new Float32Array(kept * 3) : undefined;
  for (let old = 0; old < vertexCount; old++) {
    const nw = remap[old]!;
    if (nw < 0) continue;
    for (let c = 0; c < 3; c++) {
      positions[nw * 3 + c] = mesh.positions[old * 3 + c]!;
      if (colors) colors[nw * 3 + c] = mesh.colors![old * 3 + c]!;
    }
  }
  return { positions, indices: Uint32Array.from(indices), colors };
}

/**
 * TripoSR's frame has z up (the object's width runs along y, its depth along x). The viewer frame has y up:
 * (x, y, z) becomes (-y, z, -x), the rotation TripoSR's own demo applies. A rotation, so faces keep facing out.
 */
export function toViewerFrame(mesh: Mesh): Mesh {
  const p = mesh.positions, out = new Float32Array(p.length);
  for (let v = 0; v < p.length; v += 3) {
    out[v] = -p[v + 1]!;
    out[v + 1] = p[v + 2]!;
    out[v + 2] = -p[v]!;
  }
  return { ...mesh, positions: out };
}

/** Stands the object on y = 0, centred on x and z, and scales it so its largest side is 1. `scale` is the factor used. */
export function groundAndScale(mesh: Mesh): { mesh: Mesh; scale: number } {
  const p = mesh.positions;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < p.length; v += 3)
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, p[v + a]!);
      hi[a] = Math.max(hi[a]!, p[v + a]!);
    }
  const extent = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
  const scale = extent > 0 ? 1 / extent : 1;
  const cx = (lo[0]! + hi[0]!) / 2, cz = (lo[2]! + hi[2]!) / 2;
  const out = new Float32Array(p.length);
  for (let v = 0; v < p.length; v += 3) {
    out[v] = (p[v]! - cx) * scale;
    out[v + 1] = (p[v + 1]! - lo[1]!) * scale;
    out[v + 2] = (p[v + 2]! - cz) * scale;
  }
  return { mesh: { ...mesh, positions: out }, scale };
}

/** Vertex normals (the faces around a vertex, weighted by area), each of length 1. */
export function computeNormals(mesh: Mesh): Float32Array {
  const p = mesh.positions, n = new Float32Array(p.length);
  for (let f = 0; f < mesh.indices.length; f += 3) {
    const a = mesh.indices[f]! * 3, b = mesh.indices[f + 1]! * 3, c = mesh.indices[f + 2]! * 3;
    const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!;
    const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!;
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x; // length = twice the area
    for (const i of [a, b, c]) {
      n[i] += nx;
      n[i + 1] += ny;
      n[i + 2] += nz;
    }
  }
  for (let v = 0; v < n.length; v += 3) {
    const len = Math.hypot(n[v]!, n[v + 1]!, n[v + 2]!);
    if (len > 0) {
      n[v] /= len;
      n[v + 1] /= len;
      n[v + 2] /= len;
    } else n[v + 1] = 1;
  }
  return n;
}
