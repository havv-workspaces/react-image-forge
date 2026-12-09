/** Same threshold as the Rust side (`shared-phash`): images whose hashes differ by at most this many bits are duplicates. */
export const DUPLICATE_MAX_DISTANCE = 6;

const HASH = /^[0-9a-fA-F]{16}$/;

/** Number of differing bits of two 16-hex-digit hashes; a malformed hash is as far away as possible (64). */
export function hammingHex(a: string, b: string): number {
  if (!HASH.test(a) || !HASH.test(b)) return 64;
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x > 0n) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}

/** The earliest row before `id` (in list order) whose hash is within the threshold, if any. */
export function duplicateOf(order: readonly string[], hashes: ReadonlyMap<string, string>, id: string): string | undefined {
  const mine = hashes.get(id);
  if (!mine) return undefined;
  for (const other of order) {
    if (other === id) return undefined;
    const h = hashes.get(other);
    if (h && hammingHex(mine, h) <= DUPLICATE_MAX_DISTANCE) return other;
  }
  return undefined;
}
