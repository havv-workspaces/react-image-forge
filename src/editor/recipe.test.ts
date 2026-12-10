import { describe, expect, it } from "vitest";
import { defaultRecipe, isIdentity, sanitize, toOption } from "./recipe";

describe("recipe", () => {
  it("the default is the identity and is not sent", () => {
    expect(isIdentity(defaultRecipe())).toBe(true);
    expect(toOption(defaultRecipe())).toBeNull();
  });
  it("any change is not the identity", () => {
    for (const patch of [{ exposure: 0.1 }, { rotate: 90 }, { flipV: true }, { crop: { x: 0, y: 0, w: 5, h: 5 } }, { curve: [[0, 0], [0.5, 0.7], [1, 1]] }]) {
      expect(isIdentity(sanitize(patch))).toBe(false);
    }
  });
  it("a curve through the corners is no curve (same as the Rust core)", () => {
    expect(isIdentity(sanitize({ curve: [[0, 0], [1, 1]] }))).toBe(true);
    expect(isIdentity(sanitize({ curve: [[0, 0], [0.5, 0.5], [1, 1]] }))).toBe(false);
  });
  it("missing fields take defaults, so an older saved recipe still loads", () => {
    expect(sanitize({ v: 1, exposure: 1 })).toEqual({ ...defaultRecipe(), exposure: 1 });
    expect(sanitize(undefined)).toEqual(defaultRecipe());
    expect(sanitize("junk")).toEqual(defaultRecipe());
    expect(sanitize(null)).toEqual(defaultRecipe());
  });
  it("clamps ranges and treats non-finite numbers as 0", () => {
    const r = sanitize({ exposure: 99, contrast: -9, saturation: Number.NaN, temperature: Infinity });
    expect([r.exposure, r.contrast, r.saturation, r.temperature]).toEqual([3, -1, 0, 0]);
  });
  it("normalises rotation to quarter turns", () => {
    expect(sanitize({ rotate: -90 }).rotate).toBe(270);
    expect(sanitize({ rotate: 450 }).rotate).toBe(90);
    expect(sanitize({ rotate: 45 }).rotate).toBe(0);
    expect(sanitize({ rotate: "90" }).rotate).toBe(0);
  });
  it("drops unusable curves and crops instead of failing", () => {
    expect(sanitize({ curve: [[0.2, 0.2], [0.2, 0.9]] }).curve).toEqual([]);
    expect(sanitize({ curve: Array.from({ length: 17 }, (_, i) => [i / 17, 0.5]) }).curve).toEqual([]);
    expect(sanitize({ curve: [[1, 1], [0, 0.2]] }).curve).toEqual([[0, 0.2], [1, 1]]);
    expect(sanitize({ crop: { x: 1, y: 2, w: "3", h: 4 } }).crop).toBeNull();
    expect(sanitize({ crop: { x: -5, y: 2.9, w: 3, h: 4 } }).crop).toEqual({ x: 0, y: 2, w: 3, h: 4 });
  });
  it("is JSON-stable (stored and restored unchanged)", () => {
    const r = sanitize({ exposure: 1.5, rotate: 270, flipH: true, curve: [[0, 0.1], [1, 0.9]] });
    expect(sanitize(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });
});
