// How much of a circle the solved cameras went around the object, judged from the poses alone (no up direction, no
// object position are known). A video that covers only half the circle trains a splat that is only right from that side:
// better to say so right after the camera solve than after minutes of training. Pure.

export interface PoseLike {
  /** 3 x 3 row-major, world to camera: its rows are the camera's right, down and forward axes in the world (splat.js `cams`). */
  R: ArrayLike<number>;
  /** Translation, camera = R * world + t. */
  t: ArrayLike<number>;
}
export type CoverageVerdict = "full" | "partial" | "narrow";
export interface OrbitCoverage {
  /** Degrees of the circle around the object that have a camera (360 minus the widest empty stretch). */
  arcDeg: number;
  /** How much higher the highest camera is than the lowest, as seen from the object, in degrees. */
  elevationSpreadDeg: number;
  /** The scene's up direction (unit vector) in the splat's own frame, so a viewer can stand the object upright (missing in builds saved before it was measured). */
  up?: [number, number, number];
  verdict: CoverageVerdict;
}

type V = [number, number, number];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V): V | null => {
  const l = len(a);
  return l > 1e-12 ? scale(a, 1 / l) : null;
};
const DEG = 180 / Math.PI;

const FULL_ARC = 270;
const PARTIAL_ARC = 200;

const center = (p: PoseLike): V => [-(p.R[0]! * p.t[0]! + p.R[3]! * p.t[1]! + p.R[6]! * p.t[2]!), -(p.R[1]! * p.t[0]! + p.R[4]! * p.t[1]! + p.R[7]! * p.t[2]!), -(p.R[2]! * p.t[0]! + p.R[5]! * p.t[1]! + p.R[8]! * p.t[2]!)];
const row = (p: PoseLike, r: number): V => [p.R[r * 3]!, p.R[r * 3 + 1]!, p.R[r * 3 + 2]!];

/** The point closest to all the cameras' viewing rays (where they look), or null when the rays do not meet (all parallel). */
function lookedAt(centers: V[], forwards: V[]): V | null {
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const b: V = [0, 0, 0];
  centers.forEach((c, i) => {
    const f = forwards[i]!;
    for (let r = 0; r < 3; r++) {
      for (let k = 0; k < 3; k++) {
        const m = (r === k ? 1 : 0) - f[r]! * f[k]!;
        A[r * 3 + k]! += m;
        b[r]! += m * c[k]!;
      }
    }
  });
  const [a, bb, c, d, e, f, g, h, i] = A as [number, number, number, number, number, number, number, number, number];
  const det = a * (e * i - f * h) - bb * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-9 * centers.length ** 3) return null;
  const x = (b[0] * (e * i - f * h) - bb * (b[1] * i - f * b[2]) + c * (b[1] * h - e * b[2])) / det;
  const y = (a * (b[1] * i - f * b[2]) - b[0] * (d * i - f * g) + c * (d * b[2] - b[1] * g)) / det;
  const z = (a * (e * b[2] - b[1] * h) - bb * (d * b[2] - b[1] * g) + b[0] * (d * h - e * g)) / det;
  return [x, y, z];
}

/**
 * The scene's up, from the poses alone. A phone is held upright, so every camera's right axis is horizontal: up is the direction
 * most nearly perpendicular to all of them (the least significant axis of their spread, found by power iteration). Cameras
 * tilted down look at the object from above, so averaging their "down" axes would lean the result; this does not.
 */
function upDirection(poses: readonly PoseLike[]): V {
  const downSum = poses.reduce((s, p) => {
    const d = row(p, 1);
    return [s[0] + d[0], s[1] + d[1], s[2] + d[2]] as V;
  }, [0, 0, 0] as V);
  const guess = unit(scale(downSum, -1)) ?? ([0, 1, 0] as V);
  // M = sum of r r^T over the right axes; B = trace(M) I - M has M's smallest axis as its largest
  const M = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of poses) {
    const r = row(p, 0);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) M[i * 3 + k]! += r[i]! * r[k]!;
  }
  const tr = M[0]! + M[4]! + M[8]!;
  let u = guess;
  for (let it = 0; it < 50; it++) {
    const next: V = [0, 1, 2].map((i) => tr * u[i]! - (M[i * 3]! * u[0] + M[i * 3 + 1]! * u[1] + M[i * 3 + 2]! * u[2])) as V;
    const nu = unit(next);
    if (!nu) break;
    u = nu;
  }
  return dot(u, guess) < 0 ? scale(u, -1) : u;
}

export function orbitCoverage(poses: readonly PoseLike[]): OrbitCoverage {
  const n = poses.length;
  if (n === 0) return { arcDeg: 0, elevationSpreadDeg: 0, up: [0, 1, 0], verdict: "narrow" };
  const centers = poses.map(center);
  const forwards = poses.map((p) => unit(row(p, 2)) ?? ([0, 0, 1] as V));
  const mean = scale(centers.reduce((s, c) => [s[0] + c[0], s[1] + c[1], s[2] + c[2]] as V, [0, 0, 0] as V), 1 / n);
  const target = lookedAt(centers, forwards) ?? mean;

  const up = upDirection(poses);
  const e1 = unit(cross(up, Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])) ?? ([1, 0, 0] as V);
  const e2 = cross(up, e1);

  const az: number[] = [];
  const el: number[] = [];
  for (const c of centers) {
    const v = sub(c, target);
    const h = sub(v, scale(up, dot(v, up)));
    az.push(Math.atan2(dot(h, e2), dot(h, e1)) * DEG);
    el.push(Math.atan2(dot(v, up), len(h)) * DEG);
  }
  az.sort((x, y) => x - y);
  let maxGap = 360 - (az[n - 1]! - az[0]!); // the stretch across the seam
  for (let i = 1; i < n; i++) maxGap = Math.max(maxGap, az[i]! - az[i - 1]!);
  const arcDeg = Math.max(0, Math.min(360, 360 - maxGap));
  const verdict: CoverageVerdict = arcDeg >= FULL_ARC ? "full" : arcDeg >= PARTIAL_ARC ? "partial" : "narrow";
  const round3 = (x: number) => Math.round(x * 1000) / 1000;
  return { arcDeg: Math.round(arcDeg * 10) / 10, elevationSpreadDeg: Math.round((Math.max(...el) - Math.min(...el)) * 10) / 10, up: [round3(up[0]), round3(up[1]), round3(up[2])], verdict };
}
