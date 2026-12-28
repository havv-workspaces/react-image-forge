import { describe, expect, it } from "vitest";
import { cartoon, comic, flat } from "./toon";
import type { Rgb } from "./pixels";

const grey = (v: number, width = 32, height = 24): Rgb => ({ data: new Float32Array(width * height * 3).fill(v), width, height });
const paper = (img: Rgb) => new Float32Array(img.width * img.height).fill(1);
const spread = (img: Rgb) => Math.max(...img.data) - Math.min(...img.data);

describe("cartoon", () => {
  it("is the flat colours where there is no line, and black where there is ink", () => {
    const img = grey(0.6);
    expect([...cartoon(img, paper(img), 1.6).data]).toEqual([...flat(img, 5).data]);
    expect(cartoon(img, new Float32Array(32 * 24), 1.6).data.every((v) => v === 0)).toBe(true);
    expect(comic(img, new Float32Array(32 * 24), 1.2).data.every((v) => v === 0)).toBe(true);
  });
});

describe("comic", () => {
  it("prints dots in the mid shadows and none in the light", () => {
    expect(spread(comic(grey(0.3), paper(grey(0.3)), 1.2))).toBeGreaterThan(0.05);
    expect(spread(comic(grey(0.8), paper(grey(0.8)), 1.2))).toBeLessThan(1e-4);
  });
  it("turns a black picture black, not into nothing", () => {
    expect(comic(grey(0), paper(grey(0)), 1.2).data.every((v) => v === 0)).toBe(true);
    expect(flat(grey(0), 6).data.every((v) => v === 0)).toBe(true);
  });
});
