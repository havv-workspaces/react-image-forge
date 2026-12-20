import { describe, expect, it } from "vitest";
import { resolveRenderSize } from "./size";

describe("resolveRenderSize", () => {
  it("supersamples 2x when the texture limit allows it", () => {
    expect(resolveRenderSize({ w: 2000, h: 2000 }, { maxTexture: 8192, supersample: 2 })).toEqual({ out: { w: 2000, h: 2000 }, render: { w: 4000, h: 4000 }, supersample: 2 });
  });

  it("falls back to a smaller supersample when 2x exceeds the limit", () => {
    const r = resolveRenderSize({ w: 2000, h: 2000 }, { maxTexture: 2048, supersample: 2 });
    expect(r.supersample).toBe(1);
    expect(r.render).toEqual({ w: 2000, h: 2000 });
  });

  it("throws size_too_large when even 1x exceeds the limit", () => {
    expect(() => resolveRenderSize({ w: 4096, h: 4096 }, { maxTexture: 2048, supersample: 1 })).toThrow("size_too_large");
  });

  it("rejects non-positive or non-integer sizes", () => {
    for (const w of [0, -1, 1.5, NaN]) expect(() => resolveRenderSize({ w, h: 100 }, { maxTexture: 8192, supersample: 1 })).toThrow("bad_size");
  });

  it("caps the pixel count so a 4x request cannot exhaust memory", () => {
    const r = resolveRenderSize({ w: 2000, h: 2000 }, { maxTexture: 16384, supersample: 4 });
    expect(r.render.w * r.render.h).toBeLessThanOrEqual(4000 * 4000);
    expect(r.supersample).toBe(2);
  });
});
