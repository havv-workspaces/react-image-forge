/// <reference lib="webworker" />
// Metadata operations (inspect, strip, duplicate hash) on one file at a time; the logic is in the wasm package.
import init, * as wasm from "../../vendor/wasm/image_forge_wasm.js";
import { MAX_FILE_BYTES } from "../state";
import type { RpcRequest, RpcResponse } from "../rpc/client";

let ready: Promise<unknown> | null = null;

/** wasm throws `Error(code)`; anything else is reported as `corrupt` (never echo text). */
const codeOf = (e: unknown): string => (e instanceof Error && /^[a-z_]{3,32}$/.test(e.message) ? e.message : "corrupt");

async function bytesOf(file: File): Promise<Uint8Array> {
  if (file.size > MAX_FILE_BYTES) throw new Error("too_large");
  return new Uint8Array(await file.arrayBuffer());
}

/** Difference hash of a small decode of the picture (the browser decodes, so AVIF, GIF, BMP... work too). */
async function dhash(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file, { resizeWidth: 64, resizeQuality: "low" });
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("corrupt");
    ctx.drawImage(bitmap, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return wasm.dhashRgba(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width, height);
  } finally {
    bitmap.close();
  }
}

self.onmessage = async (e: MessageEvent<RpcRequest>) => {
  const { id, op, payload } = e.data;
  const reply = (r: RpcResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(r, transfer);
  try {
    ready ??= init();
    await ready;
  } catch {
    ready = null;
    reply({ id, ok: false, code: "worker_crashed" });
    return;
  }
  try {
    const p = payload as { file: File; keepIcc?: boolean };
    if (op === "inspect") reply({ id, ok: true, value: wasm.inspect(await bytesOf(p.file)) });
    else if (op === "strip") {
      const out = wasm.stripMetadata(await bytesOf(p.file), p.keepIcc !== false);
      const copy = out.slice().buffer as ArrayBuffer;
      reply({ id, ok: true, value: copy }, [copy]);
    } else if (op === "dhash") reply({ id, ok: true, value: await dhash(p.file) });
    else reply({ id, ok: false, code: "bad_options" });
  } catch (err) {
    reply({ id, ok: false, code: codeOf(err) });
  }
};
