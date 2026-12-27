// Pictures as planes of numbers from 0 to 1, and the few operations the looks are built from. No browser APIs.

/** RGB from 0 to 1, interleaved. */
export interface Rgb {
  data: Float32Array;
  width: number;
  height: number;
}

export function toRgb(rgba: Uint8ClampedArray, width: number, height: number): Rgb {
  const data = new Float32Array(width * height * 3);
  for (let i = 0, o = 0; i < data.length; i += 3, o += 4) {
    data[i] = rgba[o]! / 255;
    data[i + 1] = rgba[o + 1]! / 255;
    data[i + 2] = rgba[o + 2]! / 255;
  }
  spread(data, rgba, width, height);
  return { data, width, height };
}

/** Gives every fully clear pixel the colour of the nearest visible one: its own, usually black, is never seen but would bleed in. */
function spread(data: Float32Array, rgba: Uint8ClampedArray, w: number, h: number): void {
  const queue = new Int32Array(w * h);
  const done = new Uint8Array(w * h);
  let tail = 0;
  for (let i = 0; i < w * h; i++) {
    if (rgba[i * 4 + 3]) done[i] = 1, (queue[tail++] = i);
  }
  if (tail === w * h) return;
  for (let head = 0; head < tail; head++) {
    const i = queue[head]!;
    const x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= w * h || done[j]) continue;
      done[j] = 1;
      data.copyWithin(j * 3, i * 3, i * 3 + 3);
      queue[tail++] = j;
    }
  }
}

/** `alpha`: one byte per pixel. */
export function toRgba(img: Rgb, alpha: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(img.width * img.height * 4);
  for (let i = 0, o = 0; o < out.length; i += 3, o += 4) {
    out[o] = Math.round(img.data[i]! * 255);
    out[o + 1] = Math.round(img.data[i + 1]! * 255);
    out[o + 2] = Math.round(img.data[i + 2]! * 255);
    out[o + 3] = alpha[o / 4]!;
  }
  return out;
}

export function lum(img: Rgb): Float32Array {
  const out = new Float32Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * img.data[i * 3]! + 0.587 * img.data[i * 3 + 1]! + 0.114 * img.data[i * 3 + 2]!;
  return out;
}

/** A coordinate reflected back into 0..n-1, the rim repeated. */
export function reflect(v: number, n: number): number {
  const m = ((v % (2 * n)) + 2 * n) % (2 * n);
  return m < n ? m : 2 * n - 1 - m;
}

/** Gaussian blur of one plane, the picture mirrored beyond its rim. */
export function blur(plane: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.floor(4 * sigma + 0.5);
  if (r < 1) return plane.slice();
  const kernel = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += kernel[i + r] = Math.exp((-i * i) / (2 * sigma * sigma));
  for (let i = 0; i < kernel.length; i++) kernel[i]! /= sum;
  const pass = (src: Float32Array, n: number, lines: number, step: number, jump: number) => {
    const out = new Float32Array(src.length);
    const at = new Int32Array(n + 2 * r);
    for (let i = 0; i < at.length; i++) at[i] = reflect(i - r, n) * step;
    for (let line = 0; line < lines; line++) {
      const from = line * jump;
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (let k = 0; k < kernel.length; k++) v += kernel[k]! * src[from + at[i + k]!]!;
        out[from + i * step] = v;
      }
    }
    return out;
  };
  return pass(pass(plane, w, h, 1, w), h, w, w, 1);
}

/** A plane of blurred random numbers with mean 0 and deviation 1; the same seed gives the same plane. */
export function noise(w: number, h: number, sigma: number, seed: number): Float32Array {
  let state = seed >>> 0;
  const random = new Float32Array(w * h);
  for (let i = 0; i < random.length; i++) {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    random[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  return normalise(blur(random, w, h, sigma));
}

/** Shifts and scales a plane to mean 0 and deviation 1, in place; a flat plane becomes 0. */
export function normalise(plane: Float32Array): Float32Array {
  let mean = 0;
  for (const v of plane) mean += v;
  mean /= plane.length;
  let square = 0;
  for (const v of plane) square += (v - mean) ** 2;
  const scale = square / plane.length > 1e-12 ? 1 / Math.sqrt(square / plane.length) : 0;
  for (let i = 0; i < plane.length; i++) plane[i] = (plane[i]! - mean) * scale;
  return plane;
}

/** A plane read between its pixels; outside it, the nearest rim pixel. */
export function sample(plane: Float32Array, w: number, h: number, x: number, y: number, step = 1, offset = 0): number {
  const cx = x < 0 ? 0 : x > w - 1 ? w - 1 : x;
  const cy = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const fx = cx - x0;
  const fy = cy - y0;
  const at = (px: number, py: number) => plane[(py * w + px) * step + offset]!;
  const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * fx;
  const bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * fx;
  return top + (bottom - top) * fy;
}

/** The two Sobel derivatives of a plane: along x and along y. */
export function sobel(plane: Float32Array, w: number, h: number): [Float32Array, Float32Array] {
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const up = reflect(y - 1, h) * w;
    const mid = y * w;
    const down = reflect(y + 1, h) * w;
    for (let x = 0; x < w; x++) {
      const l = reflect(x - 1, w);
      const r = reflect(x + 1, w);
      gx[mid + x] = plane[up + r]! - plane[up + l]! + 2 * (plane[mid + r]! - plane[mid + l]!) + plane[down + r]! - plane[down + l]!;
      gy[mid + x] = plane[down + l]! - plane[up + l]! + 2 * (plane[down + x]! - plane[up + x]!) + plane[down + r]! - plane[up + r]!;
    }
  }
  return [gx, gy];
}
