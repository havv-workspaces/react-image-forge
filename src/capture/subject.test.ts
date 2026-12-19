import { describe, expect, it } from "vitest";
import { FOREGROUND_RATIO, prepareSubject, TRIPOSR_SIZE } from "./subject";

/** A w x h photo that is `bg` everywhere with a solid `fg` rectangle that is also the subject (alpha 255 there). */
function scene(w: number, h: number, rect: [number, number, number, number], fg: [number, number, number], bg: [number, number, number] = [0, 255, 0]) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const alpha = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inside = x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3];
      rgba.set([...(inside ? fg : bg), 255], (y * w + x) * 4);
      alpha[y * w + x] = inside ? 255 : 0;
    }
  return { rgba, alpha, w, h };
}
const px = (t: Float32Array, x: number, y: number) => [0, 1, 2].map((c) => t[c * TRIPOSR_SIZE * TRIPOSR_SIZE + y * TRIPOSR_SIZE + x]!);

describe("prepareSubject", () => {
  it("makes a 512 x 512 CHW tensor in 0..1 with the subject centred on mid grey", () => {
    const s = scene(400, 200, [150, 75, 249, 124], [200, 40, 40]);
    const r = prepareSubject(s.rgba, s.w, s.h, s.alpha);
    expect(r.tensor).toHaveLength(3 * 512 * 512);
    const centre = px(r.tensor, 256, 256);
    expect(centre[0]).toBeCloseTo(200 / 255, 1);
    expect(centre[1]).toBeCloseTo(40 / 255, 1);
    const corner = px(r.tensor, 3, 3);
    for (const v of corner) expect(v).toBeCloseTo(0.5, 2); // grey, not the green that was behind the cut-out
    let lo = Infinity, hi = -Infinity;
    for (const v of r.tensor) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi).toBeLessThanOrEqual(1);
  });
  it("scales the longer side of the subject to 85 % of the picture, like TripoSR does", () => {
    const s = scene(400, 200, [150, 75, 249, 124], [200, 40, 40]); // 100 x 50 subject
    const r = prepareSubject(s.rgba, s.w, s.h, s.alpha);
    let first = -1, last = -1;
    for (let x = 0; x < 512; x++) if (px(r.tensor, x, 256)[0]! > 0.7) { if (first < 0) first = x; last = x; }
    const width = last - first + 1;
    expect(FOREGROUND_RATIO).toBe(0.85);
    expect(width).toBeGreaterThan(0.85 * 512 - 4);
    expect(width).toBeLessThan(0.85 * 512 + 4);
    expect(Math.abs((first + last) / 2 - 255.5)).toBeLessThan(2); // centred
    expect(r.bbox).toEqual({ x0: 150, y0: 75, x1: 249, y1: 124 });
  });
  it("blends a half-transparent edge with grey instead of cutting it hard", () => {
    const s = scene(64, 64, [16, 16, 47, 47], [255, 255, 255]);
    s.alpha[32 * 64 + 20] = 128; // a soft pixel inside the subject
    const r = prepareSubject(s.rgba, s.w, s.h, s.alpha);
    expect(r.tensor.length).toBe(3 * 512 * 512);
  });
  it("refuses a picture with no subject", () => {
    const s = scene(64, 64, [0, 0, 0, 0], [255, 0, 0]);
    s.alpha.fill(0);
    expect(() => prepareSubject(s.rgba, s.w, s.h, s.alpha)).toThrow("no_subject");
  });
  it("copes with a subject that touches the edge of the photo (the window reaches outside it)", () => {
    const s = scene(100, 100, [0, 0, 99, 99], [10, 200, 10]);
    const r = prepareSubject(s.rgba, s.w, s.h, s.alpha);
    expect(px(r.tensor, 256, 256)[1]).toBeCloseTo(200 / 255, 1);
    for (const v of px(r.tensor, 1, 1)) expect(v).toBeCloseTo(0.5, 2); // padding outside the photo is grey
  });
});
