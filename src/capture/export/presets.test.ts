import { describe, expect, it } from "vitest";
import { PRESETS, cameraPose, fitDistance, presetCameras } from "./presets";

const unit = { min: [-0.3, 0, -0.5] as const, max: [0.3, 1, 0.5] as const };

describe("presets", () => {
  it("ecommerce-8 has 8 cameras at azimuth 0..315 step 45, elevation 15", () => {
    const cams = presetCameras("ecommerce-8");
    expect(cams.map((c) => c.azimuthDeg)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect(new Set(cams.map((c) => c.elevationDeg))).toEqual(new Set([15]));
  });

  it("describes sizes and backgrounds per the spec", () => {
    expect(PRESETS["ecommerce-8"]).toMatchObject({ size: { w: 2000, h: 2000 }, background: { kind: "color", hex: "#ffffff" }, groundShadow: true });
    expect(PRESETS["square-2000"]).toMatchObject({ size: { w: 2000, h: 2000 }, background: { kind: "transparent" } });
    expect(presetCameras("square-2000")).toHaveLength(1);
  });

  it("fitDistance grows with radius and shrinks with a wider fov", () => {
    expect(fitDistance(1, 30)).toBeGreaterThan(fitDistance(0.5, 30));
    expect(fitDistance(1, 60)).toBeLessThan(fitDistance(1, 30));
    expect(fitDistance(1, 30)).toBeGreaterThanOrEqual(1 / Math.sin((15 * Math.PI) / 180));
  });

  it("cameraPose looks at the bounding-box centre from the right side and height", () => {
    const [front] = presetCameras("ecommerce-8");
    const pose = cameraPose(front!, unit);
    expect(pose.target).toEqual([0, 0.5, 0]);
    expect(pose.position[0]).toBeCloseTo(0, 6); // azimuth 0 = +z axis
    expect(pose.position[2]).toBeGreaterThan(0);
    expect(pose.position[1]).toBeGreaterThan(0.5); // elevation 15 above centre
    const side = cameraPose({ ...front!, azimuthDeg: 90 }, unit);
    expect(side.position[0]).toBeGreaterThan(0);
    expect(side.position[2]).toBeCloseTo(0, 6);
  });

  it("keeps the distance equal for every azimuth (object stays framed during a turn)", () => {
    const d = (p: readonly number[], t: readonly number[]) => Math.hypot(p[0]! - t[0]!, p[1]! - t[1]!, p[2]! - t[2]!);
    const ds = presetCameras("ecommerce-8").map((c) => {
      const p = cameraPose(c, unit);
      return d(p.position, p.target);
    });
    for (const x of ds) expect(x).toBeCloseTo(ds[0]!, 6);
  });
});
