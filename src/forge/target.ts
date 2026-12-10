/** Highest number of encodes one search may spend (matches the Rust core's limit). */
export const MAX_TARGET_ENCODES = 8;

export interface TargetSearch<T> {
  value: T;
  quality: number;
  /** false when even quality 1 is over the budget: `value` is then the quality-1 (smallest) result. */
  reached: boolean;
}

/**
 * Binary search over quality 1..=100 for the highest quality whose output fits `targetBytes`.
 * Assumes output size grows with quality; a locally non-monotonic encoder can only make the result a little
 * lower than the true maximum, never larger than the budget. At most 7 encodes for the 1..=100 range.
 * Returns null when the encoder reports it is unavailable (`encodeAt` resolves null).
 */
export async function searchTarget<T>(
  encodeAt: (quality: number) => Promise<T | null>,
  sizeOf: (value: T) => number,
  targetBytes: number,
): Promise<TargetSearch<T> | null> {
  let lo = 1;
  let hi = 100;
  let best: { value: T; quality: number } | undefined;
  let smallest: { value: T; quality: number } | undefined;
  let encodes = 0;
  while (lo <= hi && encodes < MAX_TARGET_ENCODES) {
    const q = lo + Math.floor((hi - lo) / 2);
    const value = await encodeAt(q);
    encodes++;
    if (value === null) return null;
    if (sizeOf(value) <= targetBytes) {
      best = { value, quality: q };
      lo = q + 1;
    } else {
      if (!smallest || sizeOf(value) < sizeOf(smallest.value)) smallest = { value, quality: q };
      if (q === 1) break;
      hi = q - 1;
    }
  }
  if (best) return { ...best, reached: true };
  // nothing fits: the loop ends at quality 1, so `smallest` is its output
  if (smallest) return { ...smallest, reached: false };
  return null;
}
