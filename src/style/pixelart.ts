// Pixel art: a coarse grid, a small palette found in the picture, and ordered dithering.
import type { Rgb } from "./pixels";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.47);

/** The mean colour of every cell of a `cw` x `ch` grid, with a little more contrast. */
function shrink(img: Rgb, cw: number, ch: number): Float32Array {
  const out = new Float32Array(cw * ch * 3);
  for (let cy = 0; cy < ch; cy++) {
    const y0 = Math.floor((cy * img.height) / ch);
    const y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * img.height) / ch));
    for (let cx = 0; cx < cw; cx++) {
      const x0 = Math.floor((cx * img.width) / cw);
      const x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * img.width) / cw));
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += img.data[(y * img.width + x) * 3 + c]!;
        out[(cy * cw + cx) * 3 + c] = Math.max(0, Math.min(1, (sum / ((x1 - x0) * (y1 - y0)) - 0.5) * 1.12 + 0.5));
      }
    }
  }
  return out;
}

const nearest = (palette: Float32Array, r: number, g: number, b: number): number => {
  let best = 0;
  let distance = Infinity;
  for (let i = 0; i < palette.length; i += 3) {
    const d = (palette[i]! - r) ** 2 + (palette[i + 1]! - g) ** 2 + (palette[i + 2]! - b) ** 2;
    if (d < distance) {
      distance = d;
      best = i;
    }
  }
  return best;
};

/** k-means from evenly spread pixels: the same picture always gives the same palette. */
function paletteOf(pixels: Float32Array, k: number): Float32Array {
  const n = pixels.length / 3;
  const size = Math.min(k, n);
  const palette = new Float32Array(size * 3);
  // start from pixels ordered by brightness, so dark and light both get colours
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => pixels[a * 3]! + pixels[a * 3 + 1]! + pixels[a * 3 + 2]! - (pixels[b * 3]! + pixels[b * 3 + 1]! + pixels[b * 3 + 2]!));
  for (let i = 0; i < size; i++) palette.set(pixels.subarray(order[Math.floor(((i + 0.5) * n) / size)]! * 3, order[Math.floor(((i + 0.5) * n) / size)]! * 3 + 3), i * 3);
  for (let round = 0; round < 15; round++) {
    const sum = new Float64Array(size * 3);
    const count = new Int32Array(size);
    for (let i = 0; i < pixels.length; i += 3) {
      const at = nearest(palette, pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
      for (let c = 0; c < 3; c++) sum[at + c]! += pixels[i + c]!;
      count[at / 3]! += 1;
    }
    for (let i = 0; i < size; i++) if (count[i]) for (let c = 0; c < 3; c++) palette[i * 3 + c] = sum[i * 3 + c]! / count[i]!;
  }
  return palette;
}

/** `cells`: how many across; `colours`: the palette's size. */
export function pixelArt(img: Rgb, cells: number, colours: number): Rgb {
  const { width: w, height: h } = img;
  const cw = Math.max(1, Math.min(w, Math.round(cells)));
  const ch = Math.max(1, Math.min(h, Math.round((h * cw) / w)));
  const small = shrink(img, cw, ch);
  const palette = paletteOf(small, Math.max(1, Math.round(colours)));
  const chosen = new Int32Array(cw * ch);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = (y * cw + x) * 3;
      const d = BAYER[(y % 4) * 4 + (x % 4)]! * 0.05;
      chosen[y * cw + x] = nearest(palette, small[i]! + d, small[i + 1]! + d, small[i + 2]! + d);
    }
  }
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const row = Math.min(ch - 1, Math.floor(((y + 0.5) * ch) / h)) * cw;
    for (let x = 0; x < w; x++) {
      const at = chosen[row + Math.min(cw - 1, Math.floor(((x + 0.5) * cw) / w))]!;
      out.set(palette.subarray(at, at + 3), (y * w + x) * 3);
    }
  }
  return { data: out, width: w, height: h };
}
