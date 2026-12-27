/// <reference lib="webworker" />
// PNG writing and the formats a browser cannot read, off the main thread.
import init, * as wasm from "../../vendor/wasm/image_forge_wasm.js";
import type { RpcRequest, RpcResponse } from "../rpc/client";
import { MAX_FILE_BYTES } from "../state";

const MAX_PIXELS = 50_000_000;

let ready: Promise<unknown> | null = null;

async function loadWasm(): Promise<void> {
  ready ??= init().catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
}

const pngBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: "image/png" });

self.onmessage = async (e: MessageEvent<RpcRequest>) => {
  const { id, op, payload } = e.data;
  const reply = (r: RpcResponse) => (self as unknown as Worker).postMessage(r);
  // only fixed codes leave this worker (never echo text from a library)
  const failed = op === "png" ? "encode_failed" : "corrupt";
  try {
    if (op === "decode") {
      const { file } = payload as { file: unknown };
      if (!(file instanceof Blob) || file.size > MAX_FILE_BYTES) return reply({ id, ok: false, code: "bad_options" });
      await loadWasm();
      reply({ id, ok: true, value: pngBlob(wasm.convert(new Uint8Array(await file.arrayBuffer()), { target: "png" })) });
    } else if (op === "png") {
      const p = payload as { rgba: Uint8ClampedArray; width: number; height: number };
      if (p.width * p.height > MAX_PIXELS || p.rgba.length !== p.width * p.height * 4) return reply({ id, ok: false, code: "bad_options" });
      await loadWasm();
      const rgba = new Uint8Array(p.rgba.buffer, p.rgba.byteOffset, p.rgba.byteLength);
      reply({ id, ok: true, value: pngBlob(wasm.convertRgba(rgba, p.width, p.height, { target: "png" })) });
    } else reply({ id, ok: false, code: "bad_options" });
  } catch {
    reply({ id, ok: false, code: failed });
  }
};
