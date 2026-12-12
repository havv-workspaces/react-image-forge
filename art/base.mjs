// Shared by the painters: the number of variants per scene and a small reproducible random generator.
export const VARIANTS = 2;

/** xorshift32 in [0, 1). */
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}
