// Near-duplicate photos (a burst of the same frame) add nothing to a reconstruction and slow the pose search.
// A 64-bit difference hash on a thumbnail: 9x8 grayscale samples, one bit per "is this pixel brighter than its right
// neighbour". Pure; Hamming distance <= ~4 means the same picture.
import type { Thumb } from "./qc";

export type Hash64 = Uint8Array;

function lumaAt(t: Thumb, fx: number, fy: number): number {
  // Area-average a cell so a 2x bigger copy of the picture hashes the same.
  const x0 = Math.floor(fx * t.width), x1 = Math.max(x0 + 1, Math.floor((fx + 1 / 9) * t.width));
  const y0 = Math.floor(fy * t.height), y1 = Math.max(y0 + 1, Math.floor((fy + 1 / 8) * t.height));
  let sum = 0, n = 0;
  for (let y = y0; y < Math.min(y1, t.height); y++) for (let x = x0; x < Math.min(x1, t.width); x++) {
    const i = (y * t.width + x) * 4;
    sum += 0.299 * t.rgba[i]! + 0.587 * t.rgba[i + 1]! + 0.114 * t.rgba[i + 2]!;
    n++;
  }
  return n ? sum / n : 0;
}

export function differenceHash(t: Thumb): Hash64 {
  const out = new Uint8Array(8);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const l = lumaAt(t, col / 9, row / 8);
      const r = lumaAt(t, (col + 1) / 9, row / 8);
      if (l > r) out[row]! |= 1 << col;
    }
  }
  return out;
}

export function hamming(a: Hash64, b: Hash64): number {
  let d = 0;
  for (let i = 0; i < 8; i++) {
    let x = a[i]! ^ b[i]!;
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

/** Indices of photos that duplicate an EARLIER one (the first of each group is kept). */
export function findDuplicates(hashes: readonly Hash64[], maxDistance: number): number[] {
  const out: number[] = [];
  const kept: Hash64[] = [];
  hashes.forEach((h, i) => {
    if (kept.some((k) => hamming(k, h) <= maxDistance)) out.push(i);
    else kept.push(h);
  });
  return out;
}
