import { describe, expect, it } from "vitest";
import { autoBox, autoCleanupOptions, cleanupSplats, subset } from "./cleanup";
import type { Splats } from "./ply";

let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

interface P { x: number; y: number; z: number; op: number; sc: number }
function build(points: P[]): Splats {
  const n = points.length;
  const s: Splats = { count: n, position: new Float32Array(n * 3), scale: new Float32Array(n * 3), rotation: new Float32Array(n * 4), opacity: new Float32Array(n), dc: new Float32Array(n * 3), restCount: 0, rest: new Float32Array(0) };
  points.forEach((p, i) => {
    s.position.set([p.x, p.y, p.z], i * 3);
    s.scale.fill(Math.log(p.sc), i * 3, i * 3 + 3);
    s.rotation.set([1, 0, 0, 0], i * 4);
    s.opacity[i] = Math.log(p.op / (1 - p.op)); // logit
  });
  return s;
}
/** A unit-ish blob of 2000 solid splats at the origin plus the three kinds of junk a real run leaves. */
function scene() {
  const pts: P[] = [];
  for (let i = 0; i < 2000; i++) {
    let x, y, z;
    do { x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1; } while (x * x + y * y + z * z > 1);
    pts.push({ x: x * 0.5, y: y * 0.5, z: z * 0.5, op: 0.9, sc: 0.02 });
  }
  const object = pts.length;
  for (let i = 0; i < 30; i++) pts.push({ x: 4 + rnd(), y: rnd(), z: rnd(), op: 0.9, sc: 0.02 }); // far-away solid clump (floater)
  const clump = 30;
  for (let i = 0; i < 40; i++) pts.push({ x: rnd() * 0.8 - 0.4, y: rnd() * 0.8 - 0.4, z: rnd() * 0.8 - 0.4, op: 0.02, sc: 0.02 }); // haze: nearly transparent
  for (let i = 0; i < 20; i++) pts.push({ x: rnd() * 0.8 - 0.4, y: rnd() * 0.8 - 0.4, z: rnd() * 0.8 - 0.4, op: 0.9, sc: 0.8 }); // huge blobs
  return { s: build(pts), object, clump };
}

describe("cleanupSplats", () => {
  it("drops transparent, oversized and far-away splats and keeps the object", () => {
    const { s, object } = scene();
    const { splats, stats } = cleanupSplats(s, { minOpacity: 0.1, maxScale: 0.2, voxel: 0.1, minComponentShare: 0.05 });
    expect(stats.lowOpacity).toBe(40);
    expect(stats.tooLarge).toBe(20);
    expect(stats.detached).toBe(30);
    expect(splats.count).toBe(object);
    expect(stats.kept).toBe(object);
    for (let i = 0; i < splats.count; i++) expect(Math.hypot(splats.position[i * 3]!, splats.position[i * 3 + 1]!, splats.position[i * 3 + 2]!)).toBeLessThanOrEqual(0.51);
  });

  it("crops to a box when one is given", () => {
    const { s } = scene();
    const { splats, stats } = cleanupSplats(s, { box: { min: [-0.1, -0.1, -0.1], max: [0.1, 0.1, 0.1] }, minOpacity: 0, maxScale: Infinity, voxel: 0, minComponentShare: 0 });
    expect(stats.outsideBox).toBe(s.count - splats.count);
    for (let i = 0; i < splats.count; i++) for (let k = 0; k < 3; k++) expect(Math.abs(splats.position[i * 3 + k]!)).toBeLessThanOrEqual(0.1);
  });

  it("does not mutate its input, and an empty or all-removed set gives an empty set, not an error", () => {
    const { s } = scene();
    const before = s.position.slice();
    cleanupSplats(s, { minOpacity: 2 });
    expect([...s.position]).toEqual([...before]);
    const r = cleanupSplats(s, { minOpacity: 2 });
    expect(r.splats.count).toBe(0);
    expect(cleanupSplats(subset(s, []), {}).splats.count).toBe(0);
  });

  it("keeps two separate large parts of one object (a lid and a cup), drops only small islands", () => {
    const pts: P[] = [];
    for (let i = 0; i < 1000; i++) pts.push({ x: rnd() * 0.4, y: rnd() * 0.4, z: rnd() * 0.4, op: 0.9, sc: 0.02 });
    for (let i = 0; i < 400; i++) pts.push({ x: 1 + rnd() * 0.4, y: rnd() * 0.4, z: rnd() * 0.4, op: 0.9, sc: 0.02 });
    for (let i = 0; i < 5; i++) pts.push({ x: -2 + rnd() * 0.1, y: 0, z: 0, op: 0.9, sc: 0.02 });
    const { splats } = cleanupSplats(build(pts), { minOpacity: 0.1, maxScale: 0.2, voxel: 0.1, minComponentShare: 0.1 });
    expect(splats.count).toBe(1400);
  });
});

describe("autoBox", () => {
  it("ignores far outliers and pads the result", () => {
    const { s } = scene();
    const b = autoBox(s, { trim: 0.05, margin: 0.1 });
    expect(b.max[0]).toBeLessThan(1.5);
    expect(b.min[0]).toBeLessThan(-0.4);
    expect(b.max[0]).toBeGreaterThan(0.4);
  });
});

describe("cleanupSplats: needles", () => {
  /** Splats of a round blob plus a few needles: one long axis, the other two short (scale is stored as logs). */
  function withNeedles() {
    const pts: P[] = [];
    for (let i = 0; i < 200; i++) pts.push({ x: rnd() * 0.4 - 0.2, y: rnd() * 0.4 - 0.2, z: rnd() * 0.4 - 0.2, op: 0.9, sc: 0.02 });
    const s = build(pts);
    const needle = build([{ x: 0, y: 0, z: 0, op: 0.9, sc: 0.02 }, { x: 0.1, y: 0, z: 0, op: 0.9, sc: 0.02 }]);
    needle.scale.set([Math.log(0.2), Math.log(0.01), Math.log(0.01)], 0); // aspect 20
    needle.scale.set([Math.log(0.05), Math.log(0.01), Math.log(0.04)], 3); // aspect 1.25 against the middle axis
    return { round: s, needle };
  }
  const merge = (a: Splats, b: Splats): Splats => {
    const n = a.count + b.count;
    const o: Splats = { count: n, position: new Float32Array(n * 3), scale: new Float32Array(n * 3), rotation: new Float32Array(n * 4), opacity: new Float32Array(n), dc: new Float32Array(n * 3), restCount: 0, rest: new Float32Array(0) };
    o.position.set(a.position); o.position.set(b.position, a.count * 3);
    o.scale.set(a.scale); o.scale.set(b.scale, a.count * 3);
    o.rotation.set(a.rotation); o.rotation.set(b.rotation, a.count * 4);
    o.opacity.set(a.opacity); o.opacity.set(b.opacity, a.count);
    return o;
  };
  const base = { minOpacity: 0, maxScale: Infinity, voxel: 0, minComponentShare: 0 };

  it("drops splats whose longest axis is more than maxAspect times their middle one, and counts them", () => {
    const { round, needle } = withNeedles();
    const { splats, stats } = cleanupSplats(merge(round, needle), { ...base, maxAspect: 12 });
    expect(stats.needles).toBe(1);
    expect(splats.count).toBe(201);
  });
  it("keeps a flat disc (two long axes, one short): that is a surface, not a needle", () => {
    const { round } = withNeedles();
    const disc = build([{ x: 0, y: 0, z: 0, op: 0.9, sc: 0.02 }]);
    disc.scale.set([Math.log(0.1), Math.log(0.1), Math.log(0.001)], 0);
    const { stats } = cleanupSplats(merge(round, disc), { ...base, maxAspect: 12 });
    expect(stats.needles).toBe(0);
  });
  it("is off unless asked for", () => {
    const { round, needle } = withNeedles();
    const { splats, stats } = cleanupSplats(merge(round, needle), base);
    expect(stats.needles).toBe(0);
    expect(splats.count).toBe(202);
  });
});

describe("autoCleanupOptions", () => {
  it("asks for needles (a long axis over 8 times the middle one) to be removed, measured on a real trained splat", () => {
    const { s } = scene();
    expect(autoCleanupOptions(s).maxAspect).toBe(8);
  });
});
