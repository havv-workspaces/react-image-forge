// Where an imported splat set stands in the viewer scene. 3DGS captures come out in the camera-solver frame (y down,
// any size, any centre); the viewer and the export presets expect what Fast 3D builds: y up, base on y = 0, centred,
// longest side = 1. Pure maths; the three.js side only applies the numbers.
import type { Bounds } from "../export/presets";
import { autoBox } from "./cleanup";
import type { Splats } from "./ply";

export interface Placement {
  /** world = scale * (x, -y, -z) + offset: a half-turn about x (y down -> y up), then size, then position. */
  scale: number;
  offset: [number, number, number];
  /** The object's box in world space after the placement. */
  bounds: Bounds;
}

export function placeSplats(s: Splats): Placement {
  if (s.count === 0) return { scale: 1, offset: [0, 0, 0], bounds: { min: [0, 0, 0], max: [0, 0, 0] } };
  const raw = autoBox(s, { trim: 0.01, margin: 0 }); // far strays do not stretch it
  // the same box after the half-turn about x
  const min: [number, number, number] = [raw.min[0], -raw.max[1], -raw.max[2]];
  const max: [number, number, number] = [raw.max[0], -raw.min[1], -raw.min[2]];
  const longest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const scale = longest > 1e-9 ? 1 / longest : 1;
  const offset: [number, number, number] = [-((min[0] + max[0]) / 2) * scale, -min[1] * scale, -((min[2] + max[2]) / 2) * scale];
  return {
    scale,
    offset,
    bounds: {
      min: [min[0] * scale + offset[0], 0, min[2] * scale + offset[2]],
      max: [max[0] * scale + offset[0], (max[1] - min[1]) * scale, max[2] * scale + offset[2]],
    },
  };
}

/** A splat has no geometry to catch a shadow: a soft ellipse on the floor, as wide as the footprint plus a margin. */
export function splatShadow(b: Bounds): { radiusX: number; radiusZ: number } {
  return { radiusX: ((b.max[0] - b.min[0]) / 2) * 1.35, radiusZ: ((b.max[2] - b.min[2]) / 2) * 1.35 };
}
