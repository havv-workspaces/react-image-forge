// Where an imported splat set stands in the viewer scene. 3DGS captures come out in the camera-solver frame (y down,
// any size, any centre); the viewer and the export presets expect what Fast 3D builds: y up, base on y = 0, centred,
// longest side = 1. Pure maths; the three.js side only applies the numbers.
import type { Bounds } from "../export/presets";
import { autoBox } from "./cleanup";
import type { Splats } from "./ply";

export interface Placement {
  /** world = scale * Q(p) + offset, Q the rotation `quaternion`: the half-turn about x (y down -> y up), then, when the scene's up is known, the turn that stands it upright. */
  scale: number;
  offset: [number, number, number];
  /** Unit quaternion (x, y, z, w) for the mesh. [1, 0, 0, 0] is the half-turn alone. */
  quaternion: [number, number, number, number];
  /** The object's box in world space after the placement. */
  bounds: Bounds;
}

type V3 = [number, number, number];
type Q4 = [number, number, number, number];
const HALF_TURN_X: Q4 = [1, 0, 0, 0];

const qmul = (a: Q4, b: Q4): Q4 => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
function qrotate(q: Q4, v: V3): V3 {
  const [x, y, z, w] = q;
  const cx = y * v[2] - z * v[1], cy = z * v[0] - x * v[2], cz = x * v[1] - y * v[0];
  return [v[0] + 2 * (w * cx + y * cz - z * cy), v[1] + 2 * (w * cy + z * cx - x * cz), v[2] + 2 * (w * cz + x * cy - y * cx)];
}
/** The shortest turn taking unit `from` to unit `to`. */
function qbetween(from: V3, to: V3): Q4 {
  const d = from[0] * to[0] + from[1] * to[1] + from[2] * to[2];
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) return [1, 0, 0, 0]; // opposite: any half-turn will do (about x)
  const c: V3 = [from[1] * to[2] - from[2] * to[1], from[2] * to[0] - from[0] * to[2], from[0] * to[1] - from[1] * to[0]];
  const l = Math.hypot(1 + d, ...c);
  return [c[0] / l, c[1] / l, c[2] / l, (1 + d) / l];
}

/**
 * `up` is the scene's up direction in the splat's own frame (from the camera poses); without it the capture frame is
 * taken as y down, which is only right when the first camera was held level.
 */
export function placeSplats(s: Splats, up?: readonly number[]): Placement {
  if (s.count === 0) return { scale: 1, offset: [0, 0, 0], quaternion: HALF_TURN_X, bounds: { min: [0, 0, 0], max: [0, 0, 0] } };
  let q: Q4 = HALF_TURN_X;
  if (up && up.length === 3 && up.every(Number.isFinite) && Math.hypot(up[0]!, up[1]!, up[2]!) > 1e-6) {
    const l = Math.hypot(up[0]!, up[1]!, up[2]!);
    const afterHalfTurn = qrotate(HALF_TURN_X, [up[0]! / l, up[1]! / l, up[2]! / l]);
    q = qmul(qbetween(afterHalfTurn, [0, 1, 0]), HALF_TURN_X);
    q = q.map((v) => Math.round(v * 1e9) / 1e9) as Q4; // an exact [1, 0, 0, 0] when nothing needs turning
    if (q[3] === 0 && q[1] === 0 && q[2] === 0 && Math.abs(q[0]) === 1) q = HALF_TURN_X;
  }
  // the positions after the turn, and the box that bounds the bulk of them (far strays do not stretch it)
  const turned = new Float32Array(s.count * 3);
  for (let i = 0; i < s.count; i++) {
    const v = qrotate(q, [s.position[i * 3]!, s.position[i * 3 + 1]!, s.position[i * 3 + 2]!]);
    turned[i * 3] = v[0];
    turned[i * 3 + 1] = v[1];
    turned[i * 3 + 2] = v[2];
  }
  const { min, max } = autoBox({ count: s.count, position: turned } as Splats, { trim: 0.01, margin: 0 });
  const longest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const scale = longest > 1e-9 ? 1 / longest : 1;
  const offset: V3 = [-((min[0] + max[0]) / 2) * scale, -min[1] * scale, -((min[2] + max[2]) / 2) * scale];
  return {
    scale,
    offset,
    quaternion: q,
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
