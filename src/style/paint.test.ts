import { describe, expect, it } from "vitest";
import { kuwahara } from "./kuwahara";
import { oil, watercolour } from "./paint";
import type { Rgb } from "./pixels";

const image = (width: number, height: number, at: (x: number, y: number) => [number, number, number]): Rgb => {
  const data = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 3);
  return { data, width, height };
};
/** A repeatable speckle from -0.5 to 0.5. */
const speck = (x: number, y: number) => (((x * 37 + y * 91 + x * y * 13) % 101) / 101 - 0.5);
const deviation = (v: number[]) => {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
};

describe("kuwahara", () => {
  it("leaves a flat colour alone", () => {
    const out = kuwahara(image(16, 12, () => [0.2, 0.5, 0.8]), 4);
    out.data.forEach((v, i) => expect(Math.abs(v - [0.2, 0.5, 0.8][i % 3]!)).toBeLessThan(1 / 255));
  });
  it("keeps a hard edge in place while smoothing the noise on both sides", () => {
    const noisy = image(48, 32, (x, y) => {
      const v = (x < 24 ? 0.25 : 0.75) + speck(x, y) * 0.12;
      return [v, v, v];
    });
    const out = kuwahara(noisy, 5);
    const column = (img: Rgb, x: number) => Array.from({ length: img.height }, (_, y) => img.data[(y * img.width + x) * 3]!);
    const side = (img: Rgb, from: number, to: number) => Array.from({ length: to - from }, (_, i) => column(img, from + i)).flat();
    for (const [a, b] of [[2, 20], [28, 46]] as const) expect(deviation(side(out, a, b))).toBeLessThan(deviation(side(noisy, a, b)) / 2);
    expect(Math.max(...column(out, 22))).toBeLessThan(0.45);
    expect(Math.min(...column(out, 25))).toBeGreaterThan(0.55);
  });
});

for (const [name, paint] of [["oil", (i: Rgb) => oil(i, 4)], ["watercolour", (i: Rgb) => watercolour(i, 5)]] as const) {
  describe(name, () => {
    it("is repeatable, finite and in range, whatever the size", () => {
      for (const [w, h] of [[1, 1], [1, 50], [64, 48]] as const) {
        const src = image(w, h, (x, y) => [(x % 7) / 7, (y % 5) / 5, 0.5]);
        const out = paint(src);
        expect([out.width, out.height, out.data.length]).toEqual([w, h, w * h * 3]);
        expect(out.data.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
        expect([...out.data]).toEqual([...paint(src).data]);
      }
    });
  });
}

it("watercolour of a grey picture stays grey", () => {
  const out = watercolour(image(40, 30, (x, y) => { const v = 0.3 + speck(x, y) * 0.4; return [v, v, v]; }), 5);
  for (let i = 0; i < out.data.length; i += 3) {
    expect(Math.abs(out.data[i]! - out.data[i + 1]!)).toBeLessThan(1e-4);
    expect(Math.abs(out.data[i]! - out.data[i + 2]!)).toBeLessThan(1e-4);
  }
});
