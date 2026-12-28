import { describe, expect, it } from "vitest";
import { greyInput, keepColours, recolour, toLab } from "./lab";

const picture = (...pixels: number[][]) => Uint8ClampedArray.from(pixels.flat());

describe("toLab", () => {
  it("gives the standard values for sRGB red", () => {
    const [L, a, b] = toLab(1, 0, 0);
    expect(L).toBeCloseTo(53.24, 1);
    expect(a).toBeCloseTo(80.09, 0);
    expect(b).toBeCloseTo(67.2, 0);
  });
});

describe("greyInput", () => {
  it("is the same for a coloured picture and its grey copy, so old colours never mix in", () => {
    const colour = picture([200, 40, 40, 255], [30, 160, 60, 255]);
    const [l1] = toLab(200 / 255, 40 / 255, 40 / 255);
    const [l2] = toLab(30 / 255, 160 / 255, 60 / 255);
    const input = greyInput(colour, 2, 1);
    expect(input.length).toBe(6);
    // every channel holds the grey of its pixel, and that grey has the pixel's lightness
    expect([input[0], input[2], input[4]]).toEqual([input[0], input[0], input[0]]);
    expect(toLab(input[0]!, input[2]!, input[4]!)[0]).toBeCloseTo(l1, 1);
    expect(toLab(input[1]!, input[3]!, input[5]!)[0]).toBeCloseTo(l2, 1);
  });
});

describe("recolour", () => {
  const side = 4;
  const ab = (a: number, b: number) => new Float32Array(2 * side * side).fill(a, 0, side * side).fill(b, side * side);

  it("gives grey when the model adds no colour, and keeps alpha", () => {
    const out = recolour(picture([200, 40, 40, 9], [30, 160, 60, 200]), 2, 1, ab(0, 0), side);
    for (const i of [0, 4]) {
      expect(Math.abs(out[i]! - out[i + 1]!)).toBeLessThanOrEqual(1);
      expect(Math.abs(out[i]! - out[i + 2]!)).toBeLessThanOrEqual(1);
    }
    expect([out[3], out[7]]).toEqual([9, 200]);
  });
  it("adds the colour and keeps the lightness of the original", () => {
    const src = picture([120, 120, 120, 255]);
    const out = recolour(src, 1, 1, ab(20, 25), side);
    expect(out[0]!).toBeGreaterThan(out[2]!);
    const [before] = toLab(120 / 255, 120 / 255, 120 / 255);
    const [after] = toLab(out[0]! / 255, out[1]! / 255, out[2]! / 255);
    expect(Math.abs(after - before)).toBeLessThan(0.6);
  });
});

describe("keepColours", () => {
  // two pixels: an orange and a blue; the "painting" turned both into greys of other lightness, green-tinted
  const photo = picture([220, 120, 40, 255], [40, 90, 200, 7]);
  const painted = { data: Float32Array.from([0.45, 0.6, 0.45, 0.55, 0.75, 0.55]), width: 2, height: 1 };
  const out = keepColours(photo, painted);
  const lab = (i: number) => toLab(out.data[i * 3]!, out.data[i * 3 + 1]!, out.data[i * 3 + 2]!);

  it("has the photo's colours, none of the painting's", () => {
    for (const [i, rgb] of [[0, [220, 120, 40]], [1, [40, 90, 200]]] as const) {
      const [, a, b] = toLab(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
      const got = lab(i);
      expect(Math.sign(got[1])).toBe(Math.sign(a));
      expect(Math.abs(got[2] - b)).toBeLessThan(12);
    }
  });
  it("takes the brushwork from the painting's lightness", () => {
    expect(lab(1)[0]).toBeGreaterThan(lab(0)[0]);
  });
  it("copes with a flat painting and a flat photo", () => {
    const flatOne = keepColours(picture([9, 9, 9, 255]), { data: Float32Array.from([0.5, 0.5, 0.5]), width: 1, height: 1 });
    expect(flatOne.data.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
  });
});
