/// <reference lib="webworker" />
// Thin message adapter; all logic lives in process.ts.
import init, * as wasm from "../../vendor/wasm/image_forge_wasm.js";
import { mapError, processFile, type ProcessEnv } from "./process";
import type { ConvertResult, WorkerRequest, WorkerResponse } from "./types";
import { allowOwnOriginWorkerUrls, avifThreadCount, raceTimeout, shouldRetryWithoutThreads } from "./avif-threads";
import { detectLossyWebp, encodeWebpLossy } from "./webp";

// The AVIF encoder is its own package, loaded on the first AVIF conversion only. It is optional: releases that
// still carry the encoder inside the main package have no vendor/avif, and import.meta.glob then resolves to
// nothing (the main package does the work).
const AVIF_PKG = "../../vendor/avif/image_forge_avif.js";
type AvifPkg = typeof import("../../vendor/avif/image_forge_avif.js");
const avifLoader = import.meta.glob<AvifPkg>("../../vendor/avif/image_forge_avif.js")[AVIF_PKG] as (() => Promise<AvifPkg>) | undefined;
// The same encoder built for threads (vendor/avif-mt, optional too): used on a cross-origin-isolated page with 3+
// cores, with any failure (no such file, offline, pool refused) falling back to the single-thread package.
const AVIF_MT_PKG = "../../vendor/avif-mt/image_forge_avif_mt.js";
type AvifMtPkg = typeof import("../../vendor/avif-mt/image_forge_avif_mt.js");
const avifMtLoader = import.meta.glob<AvifMtPkg>("../../vendor/avif-mt/image_forge_avif_mt.js")[AVIF_MT_PKG] as (() => Promise<AvifMtPkg>) | undefined;
// Only the pool start-up is timed, not the download: workers that never start (a refused blob: worker, a blocked
// request) must not hang the encode. A pool that starts after the limit stays parked (rayon threads sleep) next to
// the single-thread package: wasm-bindgen-rayon has no way to stop it, and the case needs a start-up over 10 s.
const POOL_START_MS = 10_000;
type Encoder = Pick<AvifPkg, "encodeAvif">;
let avif: Promise<Encoder> | null = null;
let threaded = false;

async function loadSingleThread(): Promise<Encoder> {
  if (!avifLoader) throw new Error("avif_unavailable");
  const m = await avifLoader();
  await m.default();
  return m;
}

async function loadAvif(): Promise<Encoder> {
  const threads = avifThreadCount({
    crossOriginIsolated: self.crossOriginIsolated,
    hardwareConcurrency: navigator.hardwareConcurrency,
    hasThreadsPackage: avifMtLoader !== undefined,
  });
  if (threads > 0) {
    try {
      allowOwnOriginWorkerUrls(self as unknown as Parameters<typeof allowOwnOriginWorkerUrls>[0], self.location.origin);
      const m = await avifMtLoader!();
      await m.default();
      await raceTimeout(m.initThreadPool(threads), POOL_START_MS);
      threaded = true;
      return m;
    } catch {
      // fall through to the single-thread package
    }
  }
  return loadSingleThread();
}

async function encodeAvif(rgba: Uint8Array, width: number, height: number, quality: number): Promise<Uint8Array> {
  let pkg: Encoder;
  try {
    avif ??= loadAvif();
    pkg = await avif;
  } catch {
    avif = null; // offline before first use: the next attempt tries again
    throw new Error("avif_unavailable");
  }
  if (!threaded) return pkg.encodeAvif(rgba, width, height, quality);
  try {
    return pkg.encodeAvif(rgba, width, height, quality);
  } catch (err) {
    if (!shouldRetryWithoutThreads(err)) throw err;
    // the pool may have lost a worker or its shared memory: this module is not used again, the single-thread package is
    threaded = false;
    avif = loadSingleThread();
    let single: Encoder;
    try {
      single = await avif;
    } catch {
      avif = null;
      throw new Error("avif_unavailable");
    }
    return single.encodeAvif(rgba, width, height, quality);
  }
}

const env: ProcessEnv = {
  createImageBitmap: (b) => self.createImageBitmap(b),
  OffscreenCanvas: OffscreenCanvas as unknown as ProcessEnv["OffscreenCanvas"],
  ImageData: ImageData as unknown as ProcessEnv["ImageData"],
  detectLossyWebp,
  encodeWebpLossy,
  ...(avifLoader ? { encodeAvif } : {}),
};

let ready: Promise<unknown> | null = null;

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const { id, file, opts } = e.data;
  let result: ConvertResult;
  try {
    ready ??= init();
    await ready;
  } catch {
    ready = null;
    result = { ok: false, code: "worker_crashed" };
    (self as unknown as Worker).postMessage({ id, result } satisfies WorkerResponse);
    return;
  }
  try {
    result = await processFile(wasm, file, opts, env);
  } catch (err) {
    result = { ok: false, code: mapError(err) };
  }
  const msg: WorkerResponse = { id, result };
  (self as unknown as Worker).postMessage(msg, result.ok ? [result.bytes] : []);
};
