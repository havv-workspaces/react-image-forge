// Cartoon and comic: flat steps of colour from pixel code, ink lines from a model.
import { kuwahara } from "./kuwahara";
import { blur, lum, type Rgb } from "./pixels";

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Kuwahara patches in seven soft steps of brightness, the colours a little richer and lighter. */
export function flat(img: Rgb, radius: number): Rgb {
  const patches = kuwahara(img, radius);
  const y = lum(patches);
  const out = new Float32Array(patches.data.length);
  for (let i = 0; i < y.length; i++) {
    const v = y[i]! * 7;
    const step = (Math.floor(v) + clamp(((v % 1) - 0.5) * 3 + 0.5)) / 7;
    const scale = (0.5 * step + 0.5 * y[i]!) / (y[i]! + 1e-3);
    const r = patches.data[i * 3]! * scale;
    const g = patches.data[i * 3 + 1]! * scale;
    const b = patches.data[i * 3 + 2]! * scale;
    const grey = (r + g + b) / 3;
    out[i * 3] = clamp(grey + (r - grey) * 1.35) ** 0.85;
    out[i * 3 + 1] = clamp(grey + (g - grey) * 1.35) ** 0.85;
    out[i * 3 + 2] = clamp(grey + (b - grey) * 1.35) ** 0.85;
  }
  return { data: out, width: img.width, height: img.height };
}

/** `lines`: 0 is ink, 1 is paper, one value per pixel; `weight` above 1 makes them heavier. In place. */
function ink(img: Rgb, lines: Float32Array, weight: number): Rgb {
  for (let i = 0; i < lines.length; i++) {
    const k = clamp(lines[i]!) ** weight;
    img.data[i * 3]! *= k;
    img.data[i * 3 + 1]! *= k;
    img.data[i * 3 + 2]! *= k;
  }
  return img;
}

export const cartoon = (img: Rgb, lines: Float32Array, weight: number): Rgb => ink(flat(img, 5), lines, weight);

/** Flat colours, printed dots in the mid shadows, solid black only where it is really dark, then the lines. */
export function comic(img: Rgb, lines: Float32Array, weight: number): Rgb {
  const { width: w, height: h } = img;
  const base = flat(img, 6);
  const y = blur(lum(img), w, h, 1);
  const size = 6;
  const mod = (v: number) => ((v % size) + size) % size;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = py * w + px;
      const u = mod((px + py) / Math.SQRT2) - size / 2;
      const v = mod((px - py) / Math.SQRT2) - size / 2;
      const radius = Math.sqrt(clamp(0.5 - y[i]!)) * size * 0.6;
      const dot = radius > 0 && y[i]! > 0.1 ? clamp(radius - Math.hypot(u, v) + 0.5) : 0;
      const black = clamp((0.09 - y[i]!) * 25);
      const k = (1 - 0.38 * dot) * (1 - black);
      base.data[i * 3]! *= k;
      base.data[i * 3 + 1]! *= k;
      base.data[i * 3 + 2]! *= k;
    }
  }
  return ink(base, lines, weight);
}
