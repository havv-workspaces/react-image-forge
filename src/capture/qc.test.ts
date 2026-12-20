import { describe, expect, it } from "vitest";
import { assessPhoto, sharpnessRatio, THRESHOLDS, type Thumb } from "./qc";

/** Black and white squares: a very sharp picture. */
function checker(w: number, h: number, cell = 4, lo = 0, hi = 255): Thumb {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 ? hi : lo;
      rgba.set([v, v, v, 255], (y * w + x) * 4);
    }
  return { rgba, width: w, height: h };
}
const flat = (w: number, h: number, v: number): Thumb => ({ rgba: new Uint8ClampedArray(w * h * 4).fill(v), width: w, height: h });
/** 3x3 mean, repeated: what an out-of-focus photo looks like. */
function blur(t: Thumb, passes: number): Thumb {
  let cur = t.rgba;
  for (let p = 0; p < passes; p++) {
    const next = new Uint8ClampedArray(cur.length);
    for (let y = 0; y < t.height; y++)
      for (let x = 0; x < t.width; x++)
        for (let c = 0; c < 4; c++) {
          let s = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) s += cur[(Math.min(t.height - 1, Math.max(0, y + dy)) * t.width + Math.min(t.width - 1, Math.max(0, x + dx))) * 4 + c]!;
          next[(y * t.width + x) * 4 + c] = Math.round(s / 9);
        }
    cur = next;
  }
  return { rgba: cur, width: t.width, height: t.height };
}
/** Part way between a picture and its blurred self: a photo that is a little out of focus. */
function soften(t: Thumb, k: number): Thumb {
  const b = blur(t, 1), out = new Uint8ClampedArray(t.rgba.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.round((1 - k) * t.rgba[i]! + k * b.rgba[i]!);
  return { rgba: out, width: t.width, height: t.height };
}
const BIG = { width: 3000, height: 2000 };

describe("sharpnessRatio", () => {
  it("is high for a sharp picture and falls as the same picture is blurred more", () => {
    const sharp = checker(128, 96);
    const a = sharpnessRatio(sharp), b = sharpnessRatio(blur(sharp, 1)), c = sharpnessRatio(blur(sharp, 4));
    expect(a).toBeGreaterThan(THRESHOLDS.sharpWarn);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });
  it("does not depend on how much contrast the picture has (a dim sharp photo is still sharp)", () => {
    const dim = sharpnessRatio(checker(128, 96, 4, 10, 40)), full = sharpnessRatio(checker(128, 96));
    expect(dim).toBeCloseTo(full, 1);
  });
  it("is 0 for a nearly flat picture whose only variation is noise (an extreme blur leaves just that)", () => {
    const t = flat(128, 96, 128);
    let seed = 7;
    for (let i = 0; i < t.width * t.height; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const v = 128 + (seed % 8 === 0 ? 1 : 0); // an occasional pixel one level off: the rounding noise of a flat JPEG
      t.rgba.set([v, v, v, 255], i * 4);
    }
    expect(sharpnessRatio(t)).toBe(0);
  });
  it("is 0 for a picture with no detail and for one too small to measure", () => {
    expect(sharpnessRatio(flat(64, 64, 128))).toBe(0);
    expect(sharpnessRatio(flat(3, 3, 128))).toBe(0);
  });
});

describe("assessPhoto", () => {
  it("accepts a sharp, large, normally lit photo with no remarks", () => {
    const r = assessPhoto(checker(128, 96, 4, 40, 200), BIG);
    expect(r.level).toBe("ok");
    expect(r.checks).toEqual([]);
  });
  it("warns about a slightly soft photo and refuses a very blurry one", () => {
    const base = checker(128, 96, 8, 40, 200);
    expect(assessPhoto(base, BIG).checks).toEqual([]);
    expect(assessPhoto(soften(base, 0.5), BIG).checks.map((c) => `${c.code}:${c.level}`)).toEqual(["qc.blur:warn"]);
    const blurry = assessPhoto(blur(base, 6), BIG);
    expect(blurry.checks.map((c) => `${c.code}:${c.level}`)).toEqual(["qc.blur:error"]);
    expect(blurry.level).toBe("error");
  });
  it("treats a picture with no detail at all as unusable", () => {
    expect(assessPhoto(flat(128, 96, 128), BIG).checks.map((c) => `${c.code}:${c.level}`)).toContain("qc.blur:error");
  });
  it("warns below 512 px on the short side and refuses below 256 px", () => {
    const t = checker(128, 96, 4, 40, 200);
    expect(assessPhoto(t, { width: 700, height: 480 }).checks).toEqual([{ code: "qc.small", level: "warn", value: 480 }]);
    expect(assessPhoto(t, { width: 900, height: 200 }).checks).toEqual([{ code: "qc.small", level: "error", value: 200 }]);
    expect(assessPhoto(t, { width: 512, height: 512 }).checks).toEqual([]);
  });
  it("warns when the whole picture is nearly black or nearly white, not when only the background is white", () => {
    expect(assessPhoto(checker(128, 96, 4, 0, 30), BIG).checks.map((c) => c.code)).toEqual(["qc.dark"]);
    expect(assessPhoto(checker(128, 96, 4, 250, 255), BIG).checks.map((c) => c.code)).toEqual(["qc.bright"]);
    // A product on seamless white: lots of pure white, but the picture as a whole is not blown out.
    const white = checker(128, 96, 4, 255, 255);
    for (let y = 30; y < 70; y++) for (let x = 40; x < 90; x++) white.rgba.set([60, 60, 70, 255], (y * 128 + x) * 4);
    expect(assessPhoto(white, BIG).checks.map((c) => c.code)).not.toContain("qc.bright");
  });
  it("reports every problem, most serious level wins, and the order is stable", () => {
    const r = assessPhoto(blur(checker(128, 96, 8, 0, 30), 6), { width: 300, height: 300 });
    expect(r.checks.map((c) => c.code)).toEqual(["qc.small", "qc.blur", "qc.dark"]);
    expect(r.level).toBe("error");
  });
});
