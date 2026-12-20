// The cut-out mask: the background model answers at 1024 x 1024; the photo is another size.

/** Bilinear resize of a one-byte-per-pixel mask. */
export function resizeMask(mask: Uint8Array, mw: number, mh: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(mh - 1, Math.max(0, ((y + 0.5) * mh) / h - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(mh - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(mw - 1, Math.max(0, ((x + 0.5) * mw) / w - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(mw - 1, x0 + 1), wx = fx - x0;
      const top = mask[y0 * mw + x0]! * (1 - wx) + mask[y0 * mw + x1]! * wx;
      const bottom = mask[y1 * mw + x0]! * (1 - wx) + mask[y1 * mw + x1]! * wx;
      out[y * w + x] = Math.round(top * (1 - wy) + bottom * wy);
    }
  }
  return out;
}

const LOW = 24, HIGH = 231;
/**
 * The model's mask rises from a faint haze to near solid: below LOW is background, above HIGH is the object, and
 * only the band between keeps its softness. Without this, the haze lets a trace of the photo's background into
 * the picture TripoSR sees, and it builds a skin of phantom surface from it.
 */
export function tightenMask(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i]!;
    out[i] = v <= LOW ? 0 : v >= HIGH ? 255 : Math.round(((v - LOW) * 255) / (HIGH - LOW));
  }
  return out;
}
