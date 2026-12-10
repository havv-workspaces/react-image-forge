// Pixels to model input and model output back to pixels. Pure functions over typed arrays (the worker decodes and
// resizes with the browser; the heavy compositing stays in the Rust/wasm package).

export interface TileSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  padL: number;
  padT: number;
  padR: number;
  padB: number;
}

/** RGBA8 to a normalised NCHW float tensor `[1, 3, h, w]`: `(value / 255 - mean) / std` per channel; alpha is dropped. */
export function normalizeToTensor(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, mean: readonly number[], std: readonly number[]): Float32Array {
  const n = w * h;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) out[c * n + i] = ((rgba[i * 4 + c]! / 255) - mean[c]!) / std[c]!;
  }
  return out;
}

/** A model's mask output to bytes (255 = keep): min-max normalised, or a sigmoid for logits. Non-finite values count as 0. */
export function maskToBytes(out: ArrayLike<number>, post: "min-max" | "sigmoid"): Uint8Array {
  const n = out.length;
  const bytes = new Uint8Array(n);
  if (post === "sigmoid") {
    for (let i = 0; i < n; i++) {
      const v = out[i]!;
      bytes[i] = Number.isFinite(v) ? Math.round(255 / (1 + Math.exp(-v))) : v === Number.POSITIVE_INFINITY ? 255 : 0;
    }
    return bytes;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = out[i]!;
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo;
  if (!(span > 0)) return bytes;
  for (let i = 0; i < n; i++) {
    const v = out[i]!;
    bytes[i] = Number.isFinite(v) ? Math.round((255 * (v - lo)) / span) : 0;
  }
  return bytes;
}

/** The padded region of `tile` (core plus padding) as RGB in 0..1, NCHW, with its pixel size. */
export function tileToTensor(rgba: Uint8ClampedArray | Uint8Array, imageWidth: number, tile: TileSpec): { data: Float32Array; width: number; height: number } {
  const width = tile.padL + tile.w + tile.padR;
  const height = tile.padT + tile.h + tile.padB;
  const x0 = tile.x - tile.padL;
  const y0 = tile.y - tile.padT;
  const n = width * height;
  const data = new Float32Array(3 * n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = ((y0 + y) * imageWidth + x0 + x) * 4;
      const dst = y * width + x;
      for (let c = 0; c < 3; c++) data[c * n + dst] = rgba[src + c]! / 255;
    }
  }
  return { data, width, height };
}

/** A model's RGB output (NCHW, 0..1) to opaque RGBA8; values outside 0..1 are clamped. */
export function tensorToRgba(data: ArrayLike<number>, w: number, h: number): Uint8Array {
  const n = w * h;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const v = data[c * n + i]!;
      out[i * 4 + c] = Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 255) : 0;
    }
    out[i * 4 + 3] = 255;
  }
  return out;
}
