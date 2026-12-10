import { describe, expect, it } from "vitest";
import { buildRecipe, CURVE_X, defaultControls, controlsFromRecipe } from "./model";
import { isIdentity, sanitize } from "./recipe";

describe("controls to recipe", () => {
  it("untouched controls are the identity", () => {
    expect(isIdentity(buildRecipe(defaultControls(), 1000, 800))).toBe(true);
  });
  it("crop margins in percent become a pixel rectangle of the given size", () => {
    const r = buildRecipe({ ...defaultControls(), cropL: 10, cropT: 20, cropR: 30, cropB: 0 }, 1000, 800);
    expect(r.crop).toEqual({ x: 100, y: 160, w: 600, h: 640 });
  });
  it("the same margins scale with the picture, so the preview and the full image crop the same area", () => {
    const c = { ...defaultControls(), cropL: 12.5, cropT: 25, cropR: 12.5, cropB: 25 };
    expect(buildRecipe(c, 400, 200).crop).toEqual({ x: 50, y: 50, w: 300, h: 100 });
    expect(buildRecipe(c, 4000, 2000).crop).toEqual({ x: 500, y: 500, w: 3000, h: 1000 });
  });
  it("margins that overlap still leave a 1x1 picture, never a negative or empty rectangle", () => {
    const r = buildRecipe({ ...defaultControls(), cropL: 90, cropR: 90, cropT: 95, cropB: 95 }, 100, 100);
    expect(r.crop!.w).toBeGreaterThanOrEqual(1);
    expect(r.crop!.h).toBeGreaterThanOrEqual(1);
    expect(r.crop!.x + r.crop!.w).toBeLessThanOrEqual(100);
    expect(r.crop!.y + r.crop!.h).toBeLessThanOrEqual(100);
  });
  it("a curve at its starting positions is no curve; moved points make one", () => {
    const flat = buildRecipe({ ...defaultControls(), curve: [...CURVE_X] }, 10, 10);
    expect(flat.curve).toEqual([]);
    const lifted = buildRecipe({ ...defaultControls(), curve: [0, 0.4, 0.5, 0.75, 1] }, 10, 10);
    expect(lifted.curve).toEqual([[0, 0], [0.25, 0.4], [0.5, 0.5], [0.75, 0.75], [1, 1]]);
  });
  it("rotation and flips pass through", () => {
    const r = buildRecipe({ ...defaultControls(), rotate: 270, flipH: true }, 10, 10);
    expect([r.rotate, r.flipH, r.flipV]).toEqual([270, true, false]);
  });
});

describe("recipe to controls", () => {
  it("round-trips what the editor produces", () => {
    const c = { ...defaultControls(), exposure: 0.7, contrast: -0.2, saturation: 0.3, temperature: 0.1, rotate: 90 as const, flipV: true, cropL: 10, cropT: 5, cropR: 10, cropB: 15, curve: [0, 0.3, 0.5, 0.8, 1] };
    const back = controlsFromRecipe(buildRecipe(c, 2000, 1000), 2000, 1000);
    expect(back.exposure).toBe(0.7);
    expect(back.rotate).toBe(90);
    expect(back.flipV).toBe(true);
    expect(back.cropL).toBeCloseTo(10, 1);
    expect(back.cropB).toBeCloseTo(15, 1);
    expect(back.curve).toEqual([0, 0.3, 0.5, 0.8, 1]);
  });
  it("a recipe whose curve has other points is read at the editor's five positions", () => {
    const r = sanitize({ curve: [[0, 0], [0.5, 0.8], [1, 1]] });
    const c = controlsFromRecipe(r, 10, 10);
    expect(c.curve).toHaveLength(5);
    expect(c.curve[2]).toBeCloseTo(0.8, 2);
    expect(c.curve[0]).toBe(0);
    expect(c.curve[4]).toBe(1);
  });
  it("a stored crop whose margins add up to more than 90 % is read back inside what the sliders allow", () => {
    const c = controlsFromRecipe(sanitize({ crop: { x: 70, y: 0, w: 1, h: 100 } }), 100, 100);
    expect(c.cropL + c.cropR).toBeLessThanOrEqual(90);
    expect(c.cropT + c.cropB).toBeLessThanOrEqual(90);
  });
  it("an old or empty recipe gives the default controls", () => {
    expect(controlsFromRecipe(sanitize({ v: 1 }), 10, 10)).toEqual(defaultControls());
  });
});
