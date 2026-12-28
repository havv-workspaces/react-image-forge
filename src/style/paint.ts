// Oil paint and watercolour, by pixel code. The constants are those of the looks chosen in the 2026-12-27 trial.
import { flowAngle, smear } from "./flow";
import { kuwahara } from "./kuwahara";
import { blur, lum, noise, normalise, sample, sobel, type Rgb } from "./pixels";

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Kuwahara patches, brush ridges along the edges and a light from the upper left, half mixed with the patches. */
export function oil(img: Rgb, radius: number): Rgb {
  const { width: w, height: h } = img;
  const base = kuwahara(img, radius);
  const ridges = normalise(smear(noise(w, h, 0.8, 2), flowAngle(img, 5), w, h, 10));
  const y = lum(base);
  let mean = 0;
  for (const v of y) mean += v;
  mean /= y.length;
  const relief = Float32Array.from(ridges, (v, i) => v * 0.5 + (y[i]! - mean) * 2);
  const [gx, gy] = sobel(relief, w, h);
  const out = new Float32Array(base.data.length);
  for (let i = 0; i < y.length; i++) {
    const light = (gx[i]! + gy[i]!) * 0.035;
    const grey = (base.data[i * 3]! + base.data[i * 3 + 1]! + base.data[i * 3 + 2]!) / 3;
    for (let c = 0; c < 3; c++) {
      const v = base.data[i * 3 + c]!;
      out[i * 3 + c] = 0.5 * clamp(grey + (v - grey) * 1.25 + light) + 0.5 * v;
    }
  }
  return { data: out, width: w, height: h };
}

/** Kuwahara patches with wavering rims, thinned pigment, and darker edges and blotches as wet paint leaves them. */
export function watercolour(img: Rgb, radius: number): Rgb {
  const { width: w, height: h } = img;
  const patches = kuwahara(img, radius);
  const dy = noise(w, h, 4, 31);
  const dx = noise(w, h, 4, 32);
  const moved = new Float32Array(patches.data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      for (let c = 0; c < 3; c++) moved[i * 3 + c] = sample(patches.data, w, h, x + dx[i]! * 1.2, y + dy[i]! * 1.2, 3, c);
    }
  }
  const [ex, ey] = sobel(lum({ data: moved, width: w, height: h }), w, h);
  const edge = blur(Float32Array.from(ex, (v, i) => Math.hypot(v, ey[i]!)), w, h, 1);
  const wash = noise(w, h, 22, 33);
  const blot = noise(w, h, 7, 34);
  const grain = noise(w, h, 0.8, 35);
  const out = new Float32Array(moved.length);
  for (let i = 0; i < w * h; i++) {
    const density = 0.16 * wash[i]! + 0.07 * blot[i]! + 0.05 * grain[i]! + edge[i]! * 0.7;
    const c0 = 1 - (1 - clamp(moved[i * 3]!) ** 0.75) * 0.88;
    const c1 = 1 - (1 - clamp(moved[i * 3 + 1]!) ** 0.75) * 0.88;
    const c2 = 1 - (1 - clamp(moved[i * 3 + 2]!) ** 0.75) * 0.88;
    const grey = (c0 + c1 + c2) / 3;
    for (const [c, v] of [c0, c1, c2].entries()) {
      const rich = clamp(grey + (v - grey) * 1.25);
      out[i * 3 + c] = clamp(rich - (rich - rich * rich) * density);
    }
  }
  return { data: out, width: w, height: h };
}
