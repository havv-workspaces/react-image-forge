/** GL reads pixels bottom row first; returns a copy with the rows in image order. */
export function flipRows(rgba: Uint8Array, w: number, h: number): Uint8Array {
  const stride = w * 4;
  if (rgba.length !== stride * h) throw new Error("bad_size");
  const out = new Uint8Array(rgba.length);
  for (let y = 0; y < h; y++) out.set(rgba.subarray(y * stride, (y + 1) * stride), (h - 1 - y) * stride);
  return out;
}

/**
 * In place: turns premultiplied RGBA (what an anti-aliased render over a transparent clear colour holds on its
 * edges) into straight alpha, which is what PNG stores. Without it object edges get a dark halo.
 */
export function unpremultiply(rgba: Uint8Array): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    if (a === 0 || a === 255) continue;
    for (let c = 0; c < 3; c++) rgba[i + c] = Math.min(255, Math.round((rgba[i + c]! * 255) / a));
  }
}
