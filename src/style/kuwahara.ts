// The anisotropy-free Kuwahara filter with soft weights: each pixel becomes a mix of the means of eight sectors
// around it, the flattest sectors counting the most. It paints flat patches and keeps edges.
import { blur, reflect, type Rgb } from "./pixels";

const SECTORS = 8;

/** For every offset of the window, its weight in each sector that uses it. */
function weights(radius: number): { dx: number; dy: number; parts: [number, number][] }[] {
  const side = 2 * radius + 1;
  const perSector = Array.from({ length: SECTORS }, (_, k) => {
    const raw = new Float32Array(side * side);
    for (let y = -radius; y <= radius; y++) {
      for (let x = -radius; x <= radius; x++) {
        const d = Math.hypot(x, y);
        const turn = Math.atan2(y, x) - (2 * Math.PI * k) / SECTORS;
        const off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
        if ((off <= Math.PI / SECTORS || d === 0) && d <= radius) raw[(y + radius) * side + x + radius] = Math.exp(-(d * d) / (radius * radius));
      }
    }
    const soft = blur(raw, side, side, 0.7);
    const sum = soft.reduce((a, b) => a + b, 0);
    return soft.map((v) => v / sum);
  });
  const out: { dx: number; dy: number; parts: [number, number][] }[] = [];
  for (let i = 0; i < side * side; i++) {
    const parts = perSector.map((w, k): [number, number] => [k, w[i]!]).filter(([, v]) => v > 1e-5);
    if (parts.length) out.push({ dx: (i % side) - radius, dy: Math.floor(i / side) - radius, parts });
  }
  return out;
}

export function kuwahara(img: Rgb, radius: number): Rgb {
  const { data, width: w, height: h } = img;
  const taps = weights(radius);
  const out = new Float32Array(data.length);
  const xs = new Int32Array(w + 2 * radius);
  const ys = new Int32Array(h + 2 * radius);
  for (let i = 0; i < xs.length; i++) xs[i] = reflect(i - radius, w) * 3;
  for (let i = 0; i < ys.length; i++) ys[i] = reflect(i - radius, h) * w * 3;
  // per sector: total weight, mean of r, g, b, mean of their squares
  const acc = new Float64Array(SECTORS * 7);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      acc.fill(0);
      for (const { dx, dy, parts } of taps) {
        const from = ys[y + dy + radius]! + xs[x + dx + radius]!;
        const r = data[from]!;
        const g = data[from + 1]!;
        const b = data[from + 2]!;
        for (const [k, weight] of parts) {
          const at = k * 7;
          acc[at] += weight;
          acc[at + 1] += weight * r;
          acc[at + 2] += weight * g;
          acc[at + 3] += weight * b;
          acc[at + 4] += weight * r * r;
          acc[at + 5] += weight * g * g;
          acc[at + 6] += weight * b * b;
        }
      }
      let total = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let at = 0; at < acc.length; at += 7) {
        const n = acc[at]!;
        const mr = acc[at + 1]! / n;
        const mg = acc[at + 2]! / n;
        const mb = acc[at + 3]! / n;
        const variance = Math.max(0, acc[at + 4]! / n - mr * mr) + Math.max(0, acc[at + 5]! / n - mg * mg) + Math.max(0, acc[at + 6]! / n - mb * mb);
        const s = 255 * Math.sqrt(variance);
        const s2 = s * s;
        const weight = 1 / (1 + s2 * s2 * s2 * s2);
        total += weight;
        r += weight * mr;
        g += weight * mg;
        b += weight * mb;
      }
      const to = (y * w + x) * 3;
      out[to] = r / total;
      out[to + 1] = g / total;
      out[to + 2] = b / total;
    }
  }
  return { data: out, width: w, height: h };
}
