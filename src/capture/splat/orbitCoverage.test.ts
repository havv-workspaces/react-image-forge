import { describe, expect, it } from "vitest";
import { orbitCoverage, type PoseLike } from "./orbitCoverage";

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V): V => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** A camera at `c` looking at the origin, the way the solver stores it: R's rows are the right, down and forward axes (world), t = -R c. */
function lookAtOrigin(c: V, up: V = [0, 1, 0]): PoseLike {
  const forward = norm(sub([0, 0, 0], c));
  const right = norm(cross(forward, up));
  const down = cross(forward, right);
  const R = [...right, ...down, ...forward];
  const t = [0, 1, 2].map((i) => -(R[i * 3]! * c[0] + R[i * 3 + 1]! * c[1] + R[i * 3 + 2]! * c[2]));
  return { R, t };
}
const ring = (n: number, fromDeg: number, stepDeg: number, elevDeg: number, radius = 3): PoseLike[] =>
  Array.from({ length: n }, (_, i) => {
    const a = ((fromDeg + i * stepDeg) * Math.PI) / 180, e = (elevDeg * Math.PI) / 180;
    return lookAtOrigin([radius * Math.cos(e) * Math.cos(a), radius * Math.sin(e), radius * Math.cos(e) * Math.sin(a)]);
  });

describe("orbitCoverage", () => {
  it("a full circle covers all 360 degrees", () => {
    const c = orbitCoverage(ring(24, 0, 15, 20));
    expect(c.arcDeg).toBeGreaterThanOrEqual(345);
    expect(c.verdict).toBe("full");
  });
  it("a half circle covers about 165 degrees and is called narrow", () => {
    const c = orbitCoverage(ring(12, 0, 15, 20));
    expect(c.arcDeg).toBeGreaterThan(160);
    expect(c.arcDeg).toBeLessThan(170);
    expect(c.verdict).toBe("narrow");
  });
  it("three quarters of a circle is partial", () => {
    const c = orbitCoverage(ring(18, 30, 15, 20));
    expect(c.arcDeg).toBeGreaterThan(250);
    expect(c.arcDeg).toBeLessThan(260);
    expect(c.verdict).toBe("partial");
  });
  it("reports how much the height changes: two rings at 15 and 45 degrees", () => {
    const c = orbitCoverage([...ring(24, 0, 15, 15), ...ring(24, 7, 15, 45)]);
    expect(c.elevationSpreadDeg).toBeGreaterThan(28);
    expect(c.elevationSpreadDeg).toBeLessThan(32);
    expect(orbitCoverage(ring(24, 0, 15, 20)).elevationSpreadDeg).toBeLessThan(2);
  });
  it("does not depend on which way the scene happens to be turned (the world's up is not known)", () => {
    const turned = ring(12, 0, 15, 20).map((p) => lookAtOrigin(camCenter(p).map((_, i, a) => [a[0]!, -a[2]!, a[1]!][i]!) as V, [0, 0, 1]));
    const c = orbitCoverage(turned);
    expect(c.arcDeg).toBeGreaterThan(160);
    expect(c.arcDeg).toBeLessThan(170);
  });
  it("gives zero for too few cameras and for none", () => {
    expect(orbitCoverage([]).arcDeg).toBe(0);
    expect(orbitCoverage(ring(2, 0, 90, 20)).verdict).toBe("narrow");
  });
  it("copes with every camera in the same place", () => {
    const same = Array.from({ length: 10 }, () => lookAtOrigin([3, 1, 0]));
    const c = orbitCoverage(same);
    expect(Number.isFinite(c.arcDeg)).toBe(true);
    expect(c.verdict).toBe("narrow");
  });
});

function camCenter(p: PoseLike): V {
  const { R, t } = p;
  return [-(R[0]! * t[0]! + R[3]! * t[1]! + R[6]! * t[2]!), -(R[1]! * t[0]! + R[4]! * t[1]! + R[7]! * t[2]!), -(R[2]! * t[0]! + R[5]! * t[1]! + R[8]! * t[2]!)];
}

describe("orbitCoverage: thresholds", () => {
  it("a gap of up to 90 degrees still counts as a full circle (a real 12 s handheld orbit covered 294)", () => {
    expect(orbitCoverage(ring(21, 0, 15, 20)).verdict).toBe("full"); // 300 degrees
    expect(orbitCoverage(ring(19, 0, 15, 20)).verdict).toBe("full"); // 270 degrees
    expect(orbitCoverage(ring(18, 0, 15, 20)).verdict).toBe("partial"); // 255 degrees
  });
});

describe("orbitCoverage: up", () => {
  const near = (a: readonly number[], b: readonly number[], tol = 0.02) => a.every((v, i) => Math.abs(v - b[i]!) < tol);
  it("reports the scene's up as a unit vector: +y for cameras held upright in a y-up world", () => {
    const up = orbitCoverage(ring(24, 0, 15, 20)).up!;
    expect(Math.hypot(...up)).toBeCloseTo(1);
    expect(near(up, [0, 1, 0])).toBe(true);
  });
  it("follows the scene when it is turned: z up", () => {
    const turned = ring(24, 0, 15, 20).map((p) => lookAtOrigin(camCenter(p).map((_, i, a) => [a[0]!, -a[2]!, a[1]!][i]!) as V, [0, 0, 1]));
    expect(near(orbitCoverage(turned).up!, [0, 0, 1])).toBe(true);
  });
  it("is still +y for a partial orbit with the cameras looking down at 35 degrees", () => {
    expect(near(orbitCoverage(ring(14, 0, 15, 35)).up!, [0, 1, 0], 0.03)).toBe(true);
  });
  it("falls back to +y with no cameras", () => {
    expect(orbitCoverage([]).up).toEqual([0, 1, 0]);
  });
});
