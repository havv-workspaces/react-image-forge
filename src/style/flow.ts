// The direction of the picture's edges, and smearing along it: what gives a brush stroke its direction.
import { blur, sample, sobel, lum, type Rgb } from "./pixels";

/** For every pixel the angle that runs along the nearest edges. */
export function flowAngle(img: Rgb, sigma: number): Float32Array {
  const { width: w, height: h } = img;
  const [gx, gy] = sobel(lum(img), w, h);
  const n = w * h;
  const xx = new Float32Array(n);
  const xy = new Float32Array(n);
  const yy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    xx[i] = gx[i]! * gx[i]!;
    xy[i] = gx[i]! * gy[i]!;
    yy[i] = gy[i]! * gy[i]!;
  }
  const e = blur(xx, w, h, sigma);
  const f = blur(xy, w, h, sigma);
  const g = blur(yy, w, h, sigma);
  return Float32Array.from(e, (v, i) => 0.5 * Math.atan2(2 * f[i]!, v - g[i]!) + Math.PI / 2);
}

/** Each value averaged with `length` steps along the flow on both sides of it. */
export function smear(plane: Float32Array, angle: Float32Array, w: number, h: number, length: number): Float32Array {
  const cos = Float32Array.from(angle, (a) => Math.cos(a));
  const sin = Float32Array.from(angle, (a) => Math.sin(a));
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      let sum = plane[start]!;
      for (const way of [1, -1]) {
        let px = x;
        let py = y;
        let dx = way * cos[start]!;
        let dy = way * sin[start]!;
        for (let step = 0; step < length; step++) {
          px += dx;
          py += dy;
          const i = Math.max(0, Math.min(h - 1, Math.round(py))) * w + Math.max(0, Math.min(w - 1, Math.round(px)));
          // keep going the same way: the flow has a direction but no arrow
          const turn = cos[i]! * dx + sin[i]! * dy < 0 ? -1 : 1;
          dx = turn * cos[i]!;
          dy = turn * sin[i]!;
          sum += sample(plane, w, h, px, py);
        }
      }
      out[start] = sum / (2 * length + 1);
    }
  }
  return out;
}
