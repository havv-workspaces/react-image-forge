/// <reference lib="webworker" />
// Thin message adapter; all logic lives in process.ts.
import init, * as wasm from "../../vendor/wasm/image_forge_wasm.js";
import { mapError, processFile, type ProcessEnv } from "./process";
import type { ConvertResult, WorkerRequest, WorkerResponse } from "./types";
import { detectLossyWebp, encodeWebpLossy } from "./webp";

const env: ProcessEnv = {
  createImageBitmap: (b) => self.createImageBitmap(b),
  OffscreenCanvas: OffscreenCanvas as unknown as ProcessEnv["OffscreenCanvas"],
  ImageData: ImageData as unknown as ProcessEnv["ImageData"],
  detectLossyWebp,
  encodeWebpLossy,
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
