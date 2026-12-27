import { describe, expect, it } from "vitest";
import { pixelArt } from "./pixelart";
import type { Rgb } from "./pixels";

const gradient = (width: number, height: number): Rgb => {
  const data = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([x / width, y / height, ((x * 7 + y * 3) % 11) / 11], (y * width + x) * 3);
  return { data, width, height };
};
const colour = (img: Rgb, x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 3, (y * img.width + x) * 3 + 3)).join();

describe("pixelArt", () => {
  it("uses at most the asked colours, one per cell", () => {
    const out = pixelArt(gradient(128, 96), 32, 8);
    const used = new Set<string>();
    for (let y = 0; y < 96; y++) {
      for (let x = 0; x < 128; x++) {
        used.add(colour(out, x, y));
        expect(colour(out, x, y)).toBe(colour(out, x - (x % 4), y - (y % 4)));
      }
    }
    expect(used.size).toBeGreaterThan(1);
    expect(used.size).toBeLessThanOrEqual(8);
  });
  it("is repeatable and copes with pictures smaller than the grid", () => {
    for (const [w, h] of [[1, 1], [1, 40], [40, 1], [9, 7]] as const) {
      const out = pixelArt(gradient(w, h), 128, 24);
      expect([out.width, out.height]).toEqual([w, h]);
      expect(out.data.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
      expect([...out.data]).toEqual([...pixelArt(gradient(w, h), 128, 24).data]);
    }
  });
});
