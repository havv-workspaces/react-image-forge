import type { Recipe } from "./recipe";

/** Size of the picture after the crop and the rotation, for a `w` x `h` source (mirrors the Rust `geometry`). */
export function outputSize(r: Recipe, w: number, h: number): { w: number; h: number; crop: { x: number; y: number; w: number; h: number } } {
  let crop = { x: 0, y: 0, w, h };
  if (r.crop && w > 0 && h > 0) {
    const x = Math.min(r.crop.x, w - 1);
    const y = Math.min(r.crop.y, h - 1);
    crop = { x, y, w: Math.min(Math.max(r.crop.w, 1), w - x), h: Math.min(Math.max(r.crop.h, 1), h - y) };
  }
  const swap = r.rotate === 90 || r.rotate === 270;
  return { w: swap ? crop.h : crop.w, h: swap ? crop.w : crop.h, crop };
}
