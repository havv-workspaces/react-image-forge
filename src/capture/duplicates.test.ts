import { describe, expect, it } from "vitest";
import { differenceHash, findDuplicates, hamming } from "./duplicates";
import type { Thumb } from "./qc";

function gradient(w: number, h: number, f: (x: number, y: number) => number): Thumb {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = f(x, y);
    rgba.set([v, v, v, 255], (y * w + x) * 4);
  }
  return { rgba, width: w, height: h };
}
const A = (w = 64, h = 48) => gradient(w, h, (x, y) => (Math.sin((x / w) * 12.8) * 60 + Math.cos((y / h) * 9.6) * 60 + 128) | 0);
const B = (w = 64, h = 48) => gradient(w, h, (x, y) => (((x * 7 + y * 13) ^ (x * y)) & 255));

describe("differenceHash", () => {
  it("is 64 bits, the same for the same picture and for the same picture at another size", () => {
    const h1 = differenceHash(A());
    expect(h1).toHaveLength(8);
    expect(hamming(h1, differenceHash(A()))).toBe(0);
    expect(hamming(h1, differenceHash(A(128, 96)))).toBeLessThanOrEqual(6);
  });
  it("survives a small brightness change but not a different picture", () => {
    const bright = A();
    for (let i = 0; i < bright.rgba.length; i += 4) for (let c = 0; c < 3; c++) bright.rgba[i + c] = Math.min(255, bright.rgba[i + c]! + 10);
    expect(hamming(differenceHash(A()), differenceHash(bright))).toBeLessThanOrEqual(4);
    expect(hamming(differenceHash(A()), differenceHash(B()))).toBeGreaterThan(12);
  });
});

describe("findDuplicates", () => {
  it("returns the later of each near-identical pair and leaves distinct pictures alone", () => {
    const a = differenceHash(A());
    const b = differenceHash(B());
    expect(findDuplicates([a, b, a, b, a], 4)).toEqual([2, 3, 4]);
    expect(findDuplicates([a, b], 4)).toEqual([]);
    expect(findDuplicates([], 4)).toEqual([]);
  });
});
