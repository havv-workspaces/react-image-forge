// Colourising: the model guesses only the colour (a and b of CIE Lab) from a grey copy; the lightness stays the
// original picture's.
import { sample, type Rgb } from "./pixels";

const WHITE = [0.95047, 1, 1.08883] as const;
const linear = (v: number) => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92);
const gamma = (v: number) => {
  const c = v < 0 ? 0 : v > 1 ? 1 : v;
  return c > 0.0031308 ? 1.055 * c ** (1 / 2.4) - 0.055 : 12.92 * c;
};
const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const back = (t: number) => (t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787);

/** sRGB from 0 to 1 -> [L 0..100, a, b]. */
export function toLab(r: number, g: number, b: number): [number, number, number] {
  const lr = linear(r);
  const lg = linear(g);
  const lb = linear(b);
  const x = f((0.412453 * lr + 0.35758 * lg + 0.180423 * lb) / WHITE[0]);
  const y = f((0.212671 * lr + 0.71516 * lg + 0.072169 * lb) / WHITE[1]);
  const z = f((0.019334 * lr + 0.119193 * lg + 0.950227 * lb) / WHITE[2]);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Lab -> sRGB from 0 to 1, out-of-range colours clipped. */
export function fromLab(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const x = back(fy + a / 500) * WHITE[0];
  const y = back(fy) * WHITE[1];
  const z = back(fy - b / 200) * WHITE[2];
  return [gamma(3.240479 * x - 1.53715 * y - 0.498535 * z), gamma(-0.969256 * x + 1.875991 * y + 0.041556 * z), gamma(0.055648 * x - 0.204043 * y + 1.057311 * z)];
}

/** The model's input: the grey of every pixel three times, NCHW, 0 to 1. Whatever colour there was is dropped. */
export function greyInput(rgba: Uint8ClampedArray, width: number, height: number): Float32Array {
  const n = width * height;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    const [L] = toLab(rgba[i * 4]! / 255, rgba[i * 4 + 1]! / 255, rgba[i * 4 + 2]! / 255);
    const [grey] = fromLab(L, 0, 0);
    out[i] = out[n + i] = out[2 * n + i] = grey;
  }
  return out;
}

/** `ab`: the model's two planes, `side` x `side`, stretched over the picture. */
export function recolour(rgba: Uint8ClampedArray, width: number, height: number, ab: Float32Array, side: number): Uint8ClampedArray {
  const a = ab.subarray(0, side * side);
  const b = ab.subarray(side * side);
  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < height; y++) {
    const sy = ((y + 0.5) * side) / height - 0.5;
    for (let x = 0; x < width; x++) {
      const sx = ((x + 0.5) * side) / width - 0.5;
      const i = (y * width + x) * 4;
      const [L] = toLab(rgba[i]! / 255, rgba[i + 1]! / 255, rgba[i + 2]! / 255);
      const [r, g, bl] = fromLab(L, sample(a, side, side, sx, sy), sample(b, side, side, sx, sy));
      out[i] = Math.round(r * 255);
      out[i + 1] = Math.round(g * 255);
      out[i + 2] = Math.round(bl * 255);
      out[i + 3] = rgba[i + 3]!;
    }
  }
  return out;
}

/**
 * The painting's brushwork in the photo's colours: a and b stay the photo's; the lightness is the painted one, pulled
 * halfway to the photo's exposure and contrast. `photo` and `painted` are the same size.
 */
export function keepColours(photo: Uint8ClampedArray, painted: Rgb): Rgb {
  const n = painted.width * painted.height;
  const own = new Float32Array(3 * n);
  const brush = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    own.set(toLab(photo[i * 4]! / 255, photo[i * 4 + 1]! / 255, photo[i * 4 + 2]! / 255), i * 3);
    brush[i] = toLab(painted.data[i * 3]!, painted.data[i * 3 + 1]!, painted.data[i * 3 + 2]!)[0];
  }
  const spread = (get: (i: number) => number) => {
    let sum = 0;
    let squares = 0;
    for (let i = 0; i < n; i++) {
      sum += get(i);
      squares += get(i) ** 2;
    }
    return { mean: sum / n, deviation: Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2)) };
  };
  const a = spread((i) => own[i * 3]!);
  const b = spread((i) => brush[i]!);
  const gain = 0.5 * (b.deviation > 1e-3 ? a.deviation / b.deviation : 1) + 0.5;
  const middle = (a.mean + b.mean) / 2;
  const data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) data.set(fromLab(Math.max(0, Math.min(100, (brush[i]! - b.mean) * gain + middle)), own[i * 3 + 1]!, own[i * 3 + 2]!), i * 3);
  return { data, width: painted.width, height: painted.height };
}
