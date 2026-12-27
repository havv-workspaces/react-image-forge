/// <reference lib="webworker" />
// Makes one look off the main thread (see render.ts). No ONNX Runtime and no wasm: plain pixel code.
import type { RpcRequest, RpcResponse } from "../rpc/client";
import { render, type RenderRequest } from "./render";

self.onmessage = (e: MessageEvent<RpcRequest>) => {
  const { id, op, payload } = e.data;
  const reply = (r: RpcResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(r, transfer);
  if (op !== "render") return reply({ id, ok: false, code: "bad_options" });
  try {
    const out = render(payload as RenderRequest);
    reply({ id, ok: true, value: out }, [out.buffer as ArrayBuffer]);
  } catch {
    // only fixed codes leave this worker (never echo text from a library)
    reply({ id, ok: false, code: "ai_failed" });
  }
};
