import { describe, expect, it } from "vitest";
import { placeSplats, splatShadow } from "./placement";
import type { Splats } from "./ply";

function cloud(points: number[][]): Splats {
  const n = points.length;
  const s: Splats = { count: n, position: new Float32Array(n * 3), scale: new Float32Array(n * 3), rotation: new Float32Array(n * 4), opacity: new Float32Array(n), dc: new Float32Array(n * 3), restCount: 0, rest: new Float32Array(0) };
  points.forEach((p, i) => s.position.set(p, i * 3));
  return s;
}
/** A grid of points over [x0,x1] x [y0,y1] x [z0,z1] plus one far stray point. */
function grid(box: number[], stray = true) {
  const pts: number[][] = [];
  const [x0, x1, y0, y1, z0, z1] = box as [number, number, number, number, number, number];
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) for (let k = 0; k <= 10; k++) pts.push([x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * j) / 10, z0 + ((z1 - z0) * k) / 10]);
  if (stray) pts.push([500, 500, 500]);
  return cloud(pts);
}

describe("placeSplats", () => {
  it("stands the object up (3DGS captures are y down), centres it, sits it on y = 0, longest side = 1", () => {
    const p = placeSplats(grid([10, 14, -20, -16, 3, 5])); // 4 x 4 x 2, y down
    expect(p.bounds.min[1]).toBeCloseTo(0, 1);
    const ext = [0, 1, 2].map((k) => p.bounds.max[k]! - p.bounds.min[k]!);
    expect(Math.max(...ext)).toBeCloseTo(1, 1);
    expect((p.bounds.min[0] + p.bounds.max[0]) / 2).toBeCloseTo(0, 1);
    expect((p.bounds.min[2] + p.bounds.max[2]) / 2).toBeCloseTo(0, 1);
  });
  it("is not stretched by a far stray splat", () => {
    const p = placeSplats(grid([0, 2, 0, 2, 0, 2]));
    expect(p.scale).toBeGreaterThan(0.3);
    expect(p.scale).toBeLessThan(0.7);
  });
  it("copes with an empty set and a single point", () => {
    expect(placeSplats(cloud([])).scale).toBe(1);
    const one = placeSplats(cloud([[1, 2, 3]]));
    expect(Number.isFinite(one.scale)).toBe(true);
    expect(one.offset.every(Number.isFinite)).toBe(true);
  });
});

describe("splatShadow", () => {
  it("is an ellipse as wide as the object's footprint, a little larger", () => {
    const s = splatShadow({ min: [-0.25, 0, -0.1], max: [0.25, 0.8, 0.1] });
    expect(s.radiusX).toBeGreaterThan(0.25);
    expect(s.radiusX).toBeLessThan(0.45);
    expect(s.radiusZ).toBeGreaterThan(0.1);
    expect(s.radiusZ).toBeLessThan(s.radiusX);
  });
});

describe("placeSplats: up", () => {
  /** A thin rod of points along `dir` (unit), `len` long, plus a ring so it is not degenerate. */
  function rod(dir: [number, number, number], len = 4) {
    const pts: number[][] = [];
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40 - 0.5) * len;
      for (const [dx, dz] of [[0, 0], [0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]]) pts.push([dir[0] * t + dx, dir[1] * t, dir[2] * t + dz]);
    }
    return cloud(pts);
  }
  const rotated = (q: number[], v: number[]) => {
    const [x, y, z, w] = q as [number, number, number, number];
    const [vx, vy, vz] = v as [number, number, number];
    // v + 2w (u x v) + 2 u x (u x v), u = (x, y, z)
    const cx = y * vz - z * vy, cy = z * vx - x * vz, cz = x * vy - y * vx;
    return [vx + 2 * (w * cx + y * cz - z * cy), vy + 2 * (w * cy + z * cx - x * cz), vz + 2 * (w * cz + x * cy - y * cx)];
  };
  it("without an up, keeps the half-turn about x it always had", () => {
    expect(placeSplats(grid([0, 1, 0, 1, 0, 1])).quaternion).toEqual([1, 0, 0, 0]);
  });
  it("an up of straight up in the capture frame (y down) is the same as none", () => {
    expect(placeSplats(grid([0, 1, 0, 1, 0, 1]), [0, -1, 0]).quaternion.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0, 0, 0]);
  });
  it("stands a tilted object upright: a rod along the scene's up ends up vertical", () => {
    const up: [number, number, number] = [Math.sin(0.5), -Math.cos(0.5), 0]; // 0.5 rad (29 degrees) off the capture frame's up
    const p = placeSplats(rod(up), up);
    const h = p.bounds.max[1] - p.bounds.min[1];
    const w = Math.max(p.bounds.max[0] - p.bounds.min[0], p.bounds.max[2] - p.bounds.min[2]);
    expect(h).toBeGreaterThan(0.95);
    expect(w).toBeLessThan(0.1);
    expect(p.bounds.min[1]).toBeCloseTo(0, 1);
    // and without it the same rod leans: it is as wide as it is tall times tan(29 degrees)
    const leaning = placeSplats(rod(up));
    expect(Math.max(leaning.bounds.max[0] - leaning.bounds.min[0], leaning.bounds.max[2] - leaning.bounds.min[2])).toBeGreaterThan(0.45);
  });
  it("the quaternion is a unit one and turns the given up to +y", () => {
    const up = norm3([0.3, -0.8, 0.4]);
    const q = placeSplats(grid([0, 1, 0, 1, 0, 1]), up).quaternion;
    expect(Math.hypot(...q)).toBeCloseTo(1);
    const v = rotated(q, up);
    expect(v[0]).toBeCloseTo(0, 5);
    expect(v[1]).toBeCloseTo(1, 5);
    expect(v[2]).toBeCloseTo(0, 5);
  });
  it("ignores an up that is not a usable direction", () => {
    expect(placeSplats(grid([0, 1, 0, 1, 0, 1]), [0, 0, 0]).quaternion).toEqual([1, 0, 0, 0]);
    expect(placeSplats(grid([0, 1, 0, 1, 0, 1]), [NaN, 1, 0]).quaternion).toEqual([1, 0, 0, 0]);
  });
});
function norm3(a: number[]): [number, number, number] {
  const l = Math.hypot(...a);
  return [a[0]! / l, a[1]! / l, a[2]! / l];
}
