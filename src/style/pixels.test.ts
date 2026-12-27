import { describe, expect, it } from "vitest";
import { blur, lum, noise, toRgb, toRgba } from "./pixels";

describe("pixels", () => {
  it("goes to RGB 0..1 and back, taking alpha from the given plane", () => {
    const rgba = new Uint8ClampedArray([255, 0, 51, 9, 0, 255, 0, 200]);
    const img = toRgb(rgba, 2, 1);
    expect(img.data[0]).toBe(1);
    expect(img.data[2]).toBeCloseTo(0.2);
    expect([...toRgba(img, new Uint8ClampedArray([9, 200]))]).toEqual([...rgba]);
  });
  it("weighs green the most in luminance", () => {
    expect(lum(toRgb(new Uint8ClampedArray([0, 255, 0, 255]), 1, 1))[0]).toBeCloseTo(0.587);
  });
  it("blur keeps a flat plane flat, also at the rim and on one pixel", () => {
    for (const [w, h] of [[1, 1], [1, 9], [8, 5]] as const) {
      const out = blur(new Float32Array(w * h).fill(0.4), w, h, 3);
      expect(out.every((v) => Math.abs(v - 0.4) < 1e-6)).toBe(true);
    }
  });
  it("noise is repeatable, zero mean and unit deviation", () => {
    const a = noise(64, 48, 1, 7);
    expect([...a]).toEqual([...noise(64, 48, 1, 7)]);
    const mean = a.reduce((s, v) => s + v, 0) / a.length;
    expect(mean).toBeCloseTo(0, 5);
    expect(Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length)).toBeCloseTo(1, 3);
    expect([...noise(1, 1, 2, 1)]).toEqual([0]);
  });
});

describe("toRgb with see-through surroundings", () => {
  it("gives fully clear pixels the colour of the nearest visible one, so no filter pulls their hidden black into the picture", () => {
    const rgba = new Uint8ClampedArray(5 * 1 * 4);
    rgba.set([200, 100, 50, 255], 2 * 4);
    const img = toRgb(rgba, 5, 1);
    for (let x = 0; x < 5; x++) expect(img.data[x * 3]).toBeCloseTo(200 / 255);
  });
  it("leaves a wholly clear picture as it is", () => {
    expect([...toRgb(new Uint8ClampedArray(8), 2, 1).data]).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
