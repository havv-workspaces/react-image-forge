/// <reference lib="webworker" />
// Thin message adapter; all logic lives in process.ts.
import init, * as wasm from "../../vendor/wasm/image_forge_wasm.js";
import { mapError, processFile, type ProcessEnv } from "./process";
import type { ConvertResult, WorkerRequest, WorkerResponse } from "./types";
import { detectLossyWebp, encodeWebpLossy } from "./webp";

// The AVIF encoder is its own package, loaded on the first AVIF conversion only. It is optional: releases that
// still carry the encoder inside the main package have no vendor/avif, and import.meta.glob then resolves to
// nothing (the main package does the work).
const AVIF_PKG = "../../vendor/avif/image_forge_avif.js";
type AvifPkg = typeof import("../../vendor/avif/image_forge_avif.js");
const avifLoader = import.meta.glob<AvifPkg>("../../vendor/avif/image_forge_avif.js")[AVIF_PKG] as (() => Promise<AvifPkg>) | undefined;
let avif: Promise<AvifPkg> | null = null;

async function encodeAvif(rgba: Uint8Array, width: number, height: number, quality: number): Promise<Uint8Array> {
  let pkg: AvifPkg;
  try {
    avif ??= avifLoader!().then(async (m) => {
      await m.default();
      return m;
    });
    pkg = await avif;
  } catch {
    avif = null; // offline before first use: the next attempt tries again
    throw new Error("avif_unavailable");
  }
  return pkg.encodeAvif(rgba, width, height, quality);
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
