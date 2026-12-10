// Whether a worker should encode AVIF with the threads package (`vendor/avif-mt`), and with how many threads.
// 0 means "use the single-thread package". The threads build needs SharedArrayBuffer (a cross-origin-isolated
// page) and is worth it from three cores up: the pool leaves one core to the page and stops at four, because
// the conversion pool may run several workers at once and each owns a pool of its own.
export interface AvifThreadEnv {
  crossOriginIsolated: boolean;
  hardwareConcurrency: number;
  hasThreadsPackage: boolean;
}

export const MAX_AVIF_THREADS = 4;

export function avifThreadCount(env: AvifThreadEnv): number {
  if (!env.hasThreadsPackage || !env.crossOriginIsolated) return 0;
  const cores = env.hardwareConcurrency;
  if (!Number.isInteger(cores) || cores <= 2) return 0;
  return Math.min(MAX_AVIF_THREADS, cores - 1);
}

/**
 * The thread pool starts its workers from a blob: URL it mints inside this worker. The page's default Trusted Types
 * policy (public/tt-policy.js) does not exist in a worker, so without one `new Worker(blobUrl)` would be refused.
 * Same rule as the page: script URLs of this origin (blob: URLs report the origin that minted them) and nothing else.
 */
export function allowOwnOriginWorkerUrls(scope: { trustedTypes?: { createPolicy(name: string, rules: object): unknown } }, origin: string): void {
  const tt = scope.trustedTypes;
  if (!tt) return;
  try {
    tt.createPolicy("default", {
      createScriptURL(url: string) {
        const u = new URL(url, origin);
        if ((u.protocol === "https:" || u.protocol === "http:" || u.protocol === "blob:") && u.origin === origin) return url;
        throw new TypeError("Blocked script URL by the Trusted Types policy");
      },
    });
  } catch {
    // a default policy already exists (created earlier in this worker): nothing to add
  }
}

/** `promise`, or a rejection with `timeout` after `ms`: a pool whose workers never start must not hang the encode. */
export function raceTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/** Codes that describe the input itself: the single-thread package would answer the same, so a retry is wasted. */
const INPUT_FAULTS = new Set(["corrupt", "too_many_pixels", "bad_options", "unsupported", "unknown_format"]);

/**
 * A threaded encode that throws may have lost a pool worker or run out of shared memory; the cached module is then
 * not to be trusted for the next file either. True: drop it and encode again with the single-thread package.
 */
export function shouldRetryWithoutThreads(err: unknown): boolean {
  return !(err instanceof Error && INPUT_FAULTS.has(err.message));
}
