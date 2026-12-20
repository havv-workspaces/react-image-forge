import { describe, expect, it } from "vitest";
import { resizeMask, tightenMask } from "./mask";

describe("resizeMask", () => {
  it("keeps a constant mask constant at any size", () => {
    const out = resizeMask(new Uint8Array(16).fill(200), 4, 4, 10, 7);
    expect(out).toHaveLength(70);
    expect(new Set(out)).toEqual(new Set([200]));
  });
  it("blends smoothly between the two sides of an edge", () => {
    const m = new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255]); // 4 x 2, left half off, right half on
    const out = resizeMask(m, 4, 2, 8, 2);
    expect(out[0]).toBe(0);
    expect(out[7]).toBe(255);
    for (let x = 1; x < 8; x++) expect(out[x]!).toBeGreaterThanOrEqual(out[x - 1]!); // never goes back
  });
  it("is the identity at the same size", () => {
    const m = Uint8Array.from({ length: 12 }, (_, i) => i * 20);
    expect(Array.from(resizeMask(m, 4, 3, 4, 3))).toEqual(Array.from(m));
  });
});

describe("tightenMask", () => {
  it("clears the faint haze the model leaves in the background and fills the nearly solid, keeping a soft edge between", () => {
    const out = tightenMask(Uint8Array.from([0, 10, 23, 24, 128, 231, 232, 245, 255]));
    expect(Array.from(out)).toEqual([0, 0, 0, 0, expect.any(Number), 255, 255, 255, 255]);
    expect(out[4]!).toBeGreaterThan(100);
    expect(out[4]!).toBeLessThan(155);
  });
  it("does not change the input", () => {
    const m = Uint8Array.from([5, 100, 250]);
    tightenMask(m);
    expect(Array.from(m)).toEqual([5, 100, 250]);
  });
});
