import { describe, expect, it } from "vitest";
import { cutHole, cutPatch, GROW, planPatches, shrinkMask } from "./crop";

function dot(w: number, h: number, ...at: [number, number][]) {
  const m = new Uint8Array(w * h);
  for (const [x, y] of at) m[y * w + x] = 1;
  return m;
}

describe("planPatches", () => {
  it("keeps a corner selection's crop inside the picture", () => {
    expect(planPatches(dot(2000, 1500, [1995, 1495]), 2000, 1500)).toEqual([{ x: 1488, y: 988, side: 512 }]);
  });
  it("gives two far areas two patches and two near ones one", () => {
    expect(planPatches(dot(3000, 3000, [100, 100], [2500, 2500]), 3000, 3000)).toHaveLength(2);
    expect(planPatches(dot(3000, 3000, [1000, 1000], [1200, 1000]), 3000, 3000)).toHaveLength(1);
  });
  it("covers an area with room around it", () => {
    const m = new Uint8Array(2000 * 2000);
    for (let y = 600; y < 1100; y++) for (let x = 600; x < 1100; x++) m[y * 2000 + x] = 1;
    expect(planPatches(m, 2000, 2000)).toEqual([{ x: 350, y: 350, side: 1000 }]);
  });
  it("gives a large area less surrounding rather than refusing it", () => {
    const m = new Uint8Array(6000 * 4000);
    m.fill(1, 2000 * 6000 + 1000, 2000 * 6000 + 3100); // 2100 wide: twice that is over the cap, the area itself is not
    expect(planPatches(m, 6000, 4000)[0]!.side).toBe(4096);
  });
  it("is empty without a selection", () => {
    expect(planPatches(new Uint8Array(100), 10, 10)).toEqual([]);
  });
  it("refuses nine far areas", () => {
    const at: [number, number][] = [];
    for (let i = 0; i < 9; i++) at.push([300 + (i % 3) * 1500, 300 + Math.floor(i / 3) * 1500]);
    expect(() => planPatches(dot(4000, 4000, ...at), 4000, 4000)).toThrow("inpaint_too_many");
  });
  it("refuses a crop wider than 4096", () => {
    const m = dot(4000, 4000, [0, 0]);
    for (let x = 0; x < 4000; x++) m[2000 * 4000 + x] = m[x * 4000 + 2000] = 1;
    m.fill(1, 0, 4000);
    expect(() => planPatches(m, 4000, 4000)).not.toThrow();
    const wide = new Uint8Array(5000 * 600);
    wide.fill(1, 300 * 5000, 301 * 5000);
    expect(() => planPatches(wide, 5000, 600)).toThrow("inpaint_too_large");
  });
});

describe("cutPatch and cutHole", () => {
  it("mirrors a picture smaller than the crop, leaving nothing empty", () => {
    const rgba = new Uint8ClampedArray(100 * 80 * 4).fill(255);
    const [p] = planPatches(dot(100, 80, [50, 40]), 100, 80);
    expect(p!.side).toBe(512);
    const cut = cutPatch(rgba, 100, 80, p!);
    expect(cut.length).toBe(512 * 512 * 4);
    expect(cut.every((v) => v === 255)).toBe(true);
  });
  it("mirrors the right pixels", () => {
    const rgba = new Uint8ClampedArray([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255]);
    const cut = cutPatch(rgba, 3, 1, { x: -2, y: 0, side: 7 });
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => cut[i * 4])).toEqual([2, 1, 1, 2, 3, 3, 2]);
  });
  it("grows the hole, and mirrors it with the picture so the model sees no copy of the object", () => {
    const hole = cutHole(dot(20, 20, [0, 0]), 20, 20, { x: -10, y: -10, side: 40 });
    expect(hole[10 * 40 + 10]).toBe(1);
    expect(hole[10 * 40 + 10 + GROW]).toBe(1);
    expect(hole[10 * 40 + 10 + GROW + 1]).toBe(0);
    expect(hole[10 * 40 + 9]).toBe(1);
    expect(hole[10 * 40]).toBe(0);
  });
});

describe("shrinkMask", () => {
  it("keeps any covered pixel", () => {
    const m = new Uint8Array(16);
    m[5] = 1;
    expect([...shrinkMask(m, 4, 2)]).toEqual([1, 0, 0, 0]);
  });
});
