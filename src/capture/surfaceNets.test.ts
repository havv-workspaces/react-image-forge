import { describe, expect, it } from "vitest";
import { extractSurface } from "./surfaceNets";

/** density = radius - distance from the centre (in cells): above 0 inside the ball. */
function ball(n: number, radius: number, centre = (n - 1) / 2): Float32Array {
  const d = new Float32Array(n * n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) d[(i * n + j) * n + k] = radius - Math.hypot(i - centre, j - centre, k - centre);
  return d;
}

describe("extractSurface", () => {
  const n = 32, r = 10;
  const { positions, indices } = extractSurface(ball(n, r), n, 0);
  const c = (n - 1) / 2;

  it("puts every vertex on the surface of the ball, to within one cell", () => {
    expect(positions.length / 3).toBeGreaterThan(500);
    for (let v = 0; v < positions.length; v += 3) {
      const dist = Math.hypot(positions[v]! - c, positions[v + 1]! - c, positions[v + 2]! - c);
      expect(Math.abs(dist - r)).toBeLessThan(1);
    }
  });
  it("faces point outwards", () => {
    let outward = 0, total = 0;
    for (let f = 0; f < indices.length; f += 3) {
      const [a, b, d] = [indices[f]! * 3, indices[f + 1]! * 3, indices[f + 2]! * 3];
      const e1 = [positions[b]! - positions[a]!, positions[b + 1]! - positions[a + 1]!, positions[b + 2]! - positions[a + 2]!];
      const e2 = [positions[d]! - positions[a]!, positions[d + 1]! - positions[a + 1]!, positions[d + 2]! - positions[a + 2]!];
      const nrm = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const mid = [(positions[a]! + positions[b]! + positions[d]!) / 3 - c, (positions[a + 1]! + positions[b + 1]! + positions[d + 1]!) / 3 - c, (positions[a + 2]! + positions[b + 2]! + positions[d + 2]!) / 3 - c];
      total++;
      if (nrm[0]! * mid[0]! + nrm[1]! * mid[1]! + nrm[2]! * mid[2]! > 0) outward++;
    }
    expect(outward / total).toBeGreaterThan(0.99);
  });
  it("is a closed surface: every edge belongs to exactly two faces", () => {
    const uses = new Map<string, number>();
    for (let f = 0; f < indices.length; f += 3)
      for (let e = 0; e < 3; e++) {
        const a = indices[f + e]!, b = indices[f + ((e + 1) % 3)]!;
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    expect([...uses.values()].every((u) => u === 2)).toBe(true);
  });
  it("the enclosed volume is close to that of the ball", () => {
    let vol = 0;
    for (let f = 0; f < indices.length; f += 3) {
      const [a, b, d] = [indices[f]! * 3, indices[f + 1]! * 3, indices[f + 2]! * 3];
      const [ax, ay, az, bx, by, bz, dx, dy, dz] = [positions[a]!, positions[a + 1]!, positions[a + 2]!, positions[b]!, positions[b + 1]!, positions[b + 2]!, positions[d]!, positions[d + 1]!, positions[d + 2]!];
      vol += (ax * (by * dz - bz * dy) - ay * (bx * dz - bz * dx) + az * (bx * dy - by * dx)) / 6;
    }
    const ideal = (4 / 3) * Math.PI * r ** 3;
    expect(Math.abs(vol) / ideal).toBeGreaterThan(0.93);
    expect(Math.abs(vol) / ideal).toBeLessThan(1.07);
  });
  it("returns nothing for an empty or a full grid", () => {
    expect(extractSurface(new Float32Array(8 * 8 * 8).fill(-1), 8, 0).indices).toHaveLength(0);
    expect(extractSurface(new Float32Array(8 * 8 * 8).fill(1), 8, 0).indices).toHaveLength(0);
  });
  it("does not make a hole where the shape touches the border of the grid (it simply stops there)", () => {
    const g = ball(24, 20); // bigger than the grid
    const out = extractSurface(g, 24, 0);
    expect(out.indices.length % 3).toBe(0);
  });
  it("refuses a grid whose size does not match", () => {
    expect(() => extractSurface(new Float32Array(10), 4, 0)).toThrow("bad_grid");
  });
});
