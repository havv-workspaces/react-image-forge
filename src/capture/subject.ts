// The photo of the object, cut out, as TripoSR wants to see it: the subject cropped to a square, scaled so its
// longer side fills 85 % of it, composited on mid grey, and resized to 512 x 512 (what TripoSR's own `run.py` does:
// resize_foreground(ratio 0.85), then grey 0.5 background). Composited on white the encoder reads the white as
// surface and adds a sheet of phantom geometry behind the object, so the grey is not optional.

export const TRIPOSR_SIZE = 512;
export const FOREGROUND_RATIO = 0.85;
/** Where the cut-out is "in": the bounding box of the pixels above this decides the crop (soft edges do not widen it). */
const SUBJECT_ALPHA = 127;
const GREY = 127.5;

export interface Bbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Prepared {
  /** CHW, 0..1, 3 x 512 x 512: the model input. */
  tensor: Float32Array;
  /** The same picture as RGBA8, for showing what the model was given. */
  rgba: Uint8ClampedArray;
  /** Bounding box (inclusive pixels) of the subject in the photo. */
  bbox: Bbox;
}

/** `rgba` is the photo, `alpha` the cut-out mask (0..255, one byte per pixel); the photo's own alpha is ignored. */
export function prepareSubject(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, alpha: Uint8Array): Prepared {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (alpha[y * width + x]! > SUBJECT_ALPHA) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) throw new Error("no_subject");

  const size = Math.max(x1 - x0 + 1, y1 - y0 + 1);
  const side = size / FOREGROUND_RATIO; // the square window, in photo pixels, that becomes the 512 picture
  const ox = (x0 + x1 + 1) / 2 - side / 2;
  const oy = (y0 + y1 + 1) / 2 - side / 2;
  const step = side / TRIPOSR_SIZE;

  /** The photo pixel composited on grey; outside the photo is grey too. */
  const comp = (x: number, y: number, c: number): number => {
    if (x < 0 || y < 0 || x >= width || y >= height) return GREY;
    const a = alpha[y * width + x]! / 255;
    return rgba[(y * width + x) * 4 + c]! * a + GREY * (1 - a);
  };

  const out = new Uint8ClampedArray(TRIPOSR_SIZE * TRIPOSR_SIZE * 4);
  const tensor = new Float32Array(3 * TRIPOSR_SIZE * TRIPOSR_SIZE);
  const plane = TRIPOSR_SIZE * TRIPOSR_SIZE;
  const px = [0, 0, 0];
  for (let v = 0; v < TRIPOSR_SIZE; v++)
    for (let u = 0; u < TRIPOSR_SIZE; u++) {
      const sx0 = ox + u * step, sy0 = oy + v * step;
      if (step >= 1) {
        // shrinking: the exact average of the photo pixels that fall in this output pixel
        const sx1 = sx0 + step, sy1 = sy0 + step;
        px[0] = px[1] = px[2] = 0;
        let total = 0;
        for (let iy = Math.floor(sy0); iy < Math.ceil(sy1); iy++) {
          const wy = Math.min(iy + 1, sy1) - Math.max(iy, sy0);
          for (let ix = Math.floor(sx0); ix < Math.ceil(sx1); ix++) {
            const w = (Math.min(ix + 1, sx1) - Math.max(ix, sx0)) * wy;
            total += w;
            for (let c = 0; c < 3; c++) px[c]! += comp(ix, iy, c) * w;
          }
        }
        for (let c = 0; c < 3; c++) px[c] = px[c]! / total;
      } else {
        // enlarging: bilinear between the four nearest photo pixels
        const fx = sx0 + step / 2 - 0.5, fy = sy0 + step / 2 - 0.5;
        const ix = Math.floor(fx), iy = Math.floor(fy), wx = fx - ix, wy = fy - iy;
        for (let c = 0; c < 3; c++) px[c] = comp(ix, iy, c) * (1 - wx) * (1 - wy) + comp(ix + 1, iy, c) * wx * (1 - wy) + comp(ix, iy + 1, c) * (1 - wx) * wy + comp(ix + 1, iy + 1, c) * wx * wy;
      }
      const i = v * TRIPOSR_SIZE + u;
      for (let c = 0; c < 3; c++) {
        out[i * 4 + c] = px[c]!;
        tensor[c * plane + i] = px[c]! / 255;
      }
      out[i * 4 + 3] = 255;
    }
  return { tensor, rgba: out, bbox: { x0, y0, x1, y1 } };
}
