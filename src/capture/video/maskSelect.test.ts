import { describe, expect, it } from "vitest";
import { judgeMask, maskStats, MASK_LIMITS, selectByMask } from "./maskSelect";

const W = 100, H = 100;
/** A mask with a filled rectangle [x0,x1) x [y0,y1) of 255 on 0. */
const rect = (x0: number, y0: number, x1: number, y1: number, w = W, h = H) => {
  const m = new Uint8Array(w * h);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 255;
  return m;
};

describe("maskStats", () => {
  it("reports the share of the picture the subject covers", () => {
    expect(maskStats(rect(25, 25, 75, 75), W, H).coverage).toBeCloseTo(0.25);
    expect(maskStats(new Uint8Array(W * H), W, H).coverage).toBe(0);
    expect(maskStats(new Uint8Array(W * H).fill(255), W, H).coverage).toBe(1);
  });
  it("counts a pixel as subject from the middle of the soft edge (128) up", () => {
    const m = new Uint8Array(W * H);
    m.fill(127, 0, 50);
    m.fill(128, 50, 100);
    expect(maskStats(m, W, H).coverage).toBeCloseTo(50 / (W * H));
  });
  it("reports the share of the picture's border the subject touches", () => {
    expect(maskStats(rect(25, 25, 75, 75), W, H).edge).toBe(0);
    // the whole top row: 100 of the 396 border pixels
    expect(maskStats(rect(0, 0, 100, 1), W, H).edge).toBeCloseTo(100 / 396);
    expect(maskStats(new Uint8Array(W * H).fill(255), W, H).edge).toBe(1);
  });
  it("works on a one pixel wide picture", () => {
    expect(maskStats(Uint8Array.of(255), 1, 1)).toEqual({ coverage: 1, edge: 1 });
  });
  it("refuses a mask whose size does not match", () => {
    expect(() => maskStats(new Uint8Array(10), W, H)).toThrow();
  });
});

describe("judgeMask", () => {
  it("accepts an object in the middle of the picture", () => {
    expect(judgeMask(maskStats(rect(25, 25, 75, 75), W, H))).toBe("ok");
  });
  it("calls a picture with nothing found (or a speck) empty", () => {
    expect(judgeMask(maskStats(new Uint8Array(W * H), W, H))).toBe("empty");
    expect(judgeMask({ coverage: MASK_LIMITS.emptyCoverage / 2, edge: 0 })).toBe("empty");
  });
  it("calls a subject under 2 % of the picture small", () => {
    expect(judgeMask(maskStats(rect(40, 40, 52, 52), W, H))).toBe("small"); // 1.44 %
    expect(judgeMask(maskStats(rect(40, 40, 55, 55), W, H))).toBe("ok"); // 2.25 %
  });
  it("calls a subject cut off by the picture's frame edge", () => {
    expect(judgeMask(maskStats(rect(0, 20, 60, 80), W, H))).toBe("edge"); // 60 of the 396 border pixels
    expect(judgeMask(maskStats(new Uint8Array(W * H).fill(255), W, H))).toBe("edge");
  });
  it("lets an object brush the edge for a few pixels", () => {
    expect(judgeMask(maskStats(rect(0, 40, 3, 60), W, H))).not.toBe("edge");
  });
  it("checks emptiness before smallness before the edge", () => {
    expect(judgeMask({ coverage: 0, edge: 1 })).toBe("empty");
    expect(judgeMask({ coverage: 0.01, edge: 1 })).toBe("small");
  });
});

describe("selectByMask", () => {
  it("keeps the good frames in order and says why each of the others went", () => {
    const stats = [
      maskStats(rect(25, 25, 75, 75), W, H),
      maskStats(new Uint8Array(W * H), W, H),
      maskStats(rect(30, 30, 70, 70), W, H),
      maskStats(rect(40, 40, 45, 45), W, H),
      maskStats(new Uint8Array(W * H).fill(255), W, H),
    ];
    expect(selectByMask(stats)).toEqual({
      keep: [0, 2],
      dropped: [
        { index: 1, verdict: "empty" },
        { index: 3, verdict: "small" },
        { index: 4, verdict: "edge" },
      ],
    });
  });
  it("keeps nothing from nothing", () => {
    expect(selectByMask([])).toEqual({ keep: [], dropped: [] });
  });
});
