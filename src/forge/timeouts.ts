import type { ConvertOptions } from "./types";

const MiB = 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 60_000;
const AVIF_TIMEOUT_MS = 240_000;
const BIG_INPUT_TIMEOUT_MS = 120_000;
const MAX_TIMEOUT_MS = 300_000;

/**
 * Watchdog limit for one job. AVIF encoding costs ~3 s per megapixel in wasm (16 MP cap => ~50 s,
 * slower on weak devices), so it gets 240 s; inputs over 20 MiB get at least 120 s; never above 300 s.
 */
export function timeoutFor(opts: ConvertOptions, fileSize: number): number {
  let ms = DEFAULT_TIMEOUT_MS;
  if (opts.target.toLowerCase() === "avif") ms = AVIF_TIMEOUT_MS;
  if (fileSize > 20 * MiB) ms = Math.max(ms, BIG_INPUT_TIMEOUT_MS);
  return Math.min(ms, MAX_TIMEOUT_MS);
}
