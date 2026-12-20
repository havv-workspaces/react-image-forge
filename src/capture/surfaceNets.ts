// Surface extraction from the density grid: naive surface nets. Each grid cell that the surface crosses gets one
// vertex (the average of where the surface cuts the cell's edges); every grid edge the surface crosses joins the four
// cells around it into a quad. It needs no lookup tables, gives a closed surface with consistently wound faces, and
// at 192^3 takes about a second in JavaScript. (TripoSR itself uses marching cubes; the shape is the same level set.)

// Grid points are indexed (x * n + y) * n + z. A point is "inside" where its value is above `level`.
const CORNER = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
] as const;
/** Cell edges as pairs of corner numbers. */
const EDGES: readonly (readonly [number, number])[] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

export interface Surface {
  /** In grid units: x, y, z each from 0 to n - 1. */
  positions: Float32Array;
  indices: Uint32Array;
}

export function extractSurface(density: Float32Array, n: number, level: number): Surface {
  if (!Number.isInteger(n) || n < 2 || density.length !== n * n * n) throw new Error("bad_grid");
  const m = n - 1;
  const cellVertex = new Int32Array(m * m * m).fill(-1);
  const pos: number[] = [];
  const nn = n * n;
  const v = new Float64Array(8);

  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++)
      for (let k = 0; k < m; k++) {
        const base = i * nn + j * n + k;
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = CORNER[c]!;
          const val = density[base + dx * nn + dy * n + dz]!;
          v[c] = val;
          if (val > level) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, count = 0;
        for (const [a, b] of EDGES) {
          if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
          const t = (level - v[a]!) / (v[b]! - v[a]!);
          const pa = CORNER[a]!, pb = CORNER[b]!;
          sx += pa[0] + t * (pb[0] - pa[0]);
          sy += pa[1] + t * (pb[1] - pa[1]);
          sz += pa[2] + t * (pb[2] - pa[2]);
          count++;
        }
        cellVertex[(i * m + j) * m + k] = pos.length / 3;
        pos.push(i + sx / count, j + sy / count, k + sz / count);
      }

  const tris: number[] = [];
  const cellAt = (i: number, j: number, k: number) => cellVertex[(i * m + j) * m + k]!;
  // For an edge from p along axis a, the four cells around it, going round the axis in the right-handed sense.
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      for (let k = 0; k < n; k++) {
        const here = density[i * nn + j * n + k]! > level;
        for (let a = 0; a < 3; a++) {
          const ni = i + (a === 0 ? 1 : 0), nj = j + (a === 1 ? 1 : 0), nk = k + (a === 2 ? 1 : 0);
          if (ni >= n || nj >= n || nk >= n) continue;
          if (here === density[ni * nn + nj * n + nk]! > level) continue;
          // the other two axes, in cyclic order: x -> (y, z), y -> (z, x), z -> (x, y)
          const u = (a + 1) % 3, w = (a + 2) % 3;
          const p = [i, j, k];
          if (p[u]! < 1 || p[w]! < 1 || p[u]! > m - 1 + 0 || p[w]! > m - 1 + 0 || p[a]! > m - 1) continue;
          const cell = (du: number, dw: number): number => {
            const q = [p[0]!, p[1]!, p[2]!];
            q[u]! -= du;
            q[w]! -= dw;
            return cellAt(q[0]!, q[1]!, q[2]!);
          };
          const q = [cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)];
          if (q.some((c) => c < 0)) continue;
          // inside before the edge and outside after it: the surface faces +a, which is the order above
          if (!here) q.reverse();
          tris.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!);
        }
      }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(tris) };
}
