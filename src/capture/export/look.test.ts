import { describe, expect, it } from "vitest";
import { cameraPose } from "./presets";
import { DEFAULT_LOOK, resolveLook, specFromPosition } from "./look";

describe("resolveLook", () => {
  it("uses the preset background and shadow until the user changes them", () => {
    const r = resolveLook(DEFAULT_LOOK, "ecommerce-8");
    expect(r.background).toEqual({ kind: "color", hex: "#ffffff" });
    expect(r.groundShadow).toBe(true);
    expect(resolveLook(DEFAULT_LOOK, "square-2000").background).toEqual({ kind: "transparent" });
  });
  it("lets an explicit background and shadow choice win", () => {
    const r = resolveLook({ ...DEFAULT_LOOK, background: { kind: "color", hex: "#112233" }, groundShadow: false }, "ecommerce-8");
    expect(r.background).toEqual({ kind: "color", hex: "#112233" });
    expect(r.groundShadow).toBe(false);
  });
  it("falls back to white for a malformed colour", () => {
    expect(resolveLook({ ...DEFAULT_LOOK, background: { kind: "color", hex: "red; x" } }, "square-2000").background).toEqual({ kind: "color", hex: "#ffffff" });
  });
});

describe("specFromPosition", () => {
  const b = { min: [-0.3, 0, -0.5], max: [0.3, 1, 0.5] } as const;
  it("inverts cameraPose", () => {
    for (const [az, el] of [[0, 15], [90, 30], [225, 10], [315, 45]] as const) {
      const p = cameraPose({ azimuthDeg: az, elevationDeg: el }, b);
      const s = specFromPosition(p.position, p.target);
      expect(s.azimuthDeg).toBeCloseTo(az, 6);
      expect(s.elevationDeg).toBeCloseTo(el, 6);
    }
  });
  it("clamps the elevation to the range a product shot can use", () => {
    expect(specFromPosition([0, 5, 0.0001], [0, 0, 0]).elevationDeg).toBe(80);
    expect(specFromPosition([0, -5, 1], [0, 0, 0]).elevationDeg).toBe(-10);
  });
});

import { viewerDpr } from "./look";

describe("viewerDpr", () => {
  it("draws at 1x while a heavy GPU job runs, otherwise at the screen's density up to 2x", () => {
    expect(viewerDpr(true, 3)).toBe(1);
    expect(viewerDpr(false, 3)).toBe(2);
    expect(viewerDpr(false, 1.5)).toBe(1.5);
    expect(viewerDpr(false, 1)).toBe(1);
  });
  it("ignores a nonsense density", () => {
    expect(viewerDpr(false, 0)).toBe(1);
    expect(viewerDpr(false, NaN)).toBe(1);
  });
});

import { parseLook } from "./look";

describe("parseLook", () => {
  it("keeps a good look as it is", () => {
    const look = { lighting: "studio-hard", background: { kind: "color", hex: "#a1b2c3" }, groundShadow: true } as const;
    expect(parseLook(look)).toEqual(look);
    expect(parseLook({ lighting: "outdoor", background: { kind: "transparent" }, groundShadow: null })).toEqual({ lighting: "outdoor", background: { kind: "transparent" }, groundShadow: null });
  });
  it("falls back field by field for anything unexpected", () => {
    expect(parseLook(null)).toEqual(DEFAULT_LOOK);
    expect(parseLook("x")).toEqual(DEFAULT_LOOK);
    expect(parseLook({ lighting: "disco" })).toEqual(DEFAULT_LOOK);
    expect(parseLook({ background: { kind: "color", hex: "red" } }).background).toEqual({ kind: "preset" });
    expect(parseLook({ groundShadow: "yes" }).groundShadow).toBeNull();
  });
});
