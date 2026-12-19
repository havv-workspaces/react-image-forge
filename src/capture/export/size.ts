export interface Size {
  w: number;
  h: number;
}
export interface ResolvedSize {
  out: Size;
  render: Size;
  supersample: 1 | 2 | 4;
}

/** Largest render target we allow (4000 x 4000 = 2000 x 2000 at 2x): bounds memory for any request. */
export const MAX_RENDER_PIXELS = 4000 * 4000;

/**
 * Picks the render size for an output size: the largest supersample (<= requested) whose target fits both the
 * GPU texture limit and MAX_RENDER_PIXELS. Throws `bad_size` for invalid input and `size_too_large` when even
 * 1x does not fit.
 */
export function resolveRenderSize(out: Size, opts: { maxTexture: number; supersample: 1 | 2 | 4 }): ResolvedSize {
  for (const v of [out.w, out.h]) if (!Number.isInteger(v) || v <= 0) throw new Error("bad_size");
  if (out.w > opts.maxTexture || out.h > opts.maxTexture) throw new Error("size_too_large");
  for (const ss of [4, 2, 1] as const) {
    if (ss > opts.supersample) continue;
    const w = out.w * ss;
    const h = out.h * ss;
    if (w > opts.maxTexture || h > opts.maxTexture) continue;
    if (ss > 1 && w * h > MAX_RENDER_PIXELS) continue;
    return { out: { ...out }, render: { w, h }, supersample: ss };
  }
  throw new Error("size_too_large");
}
