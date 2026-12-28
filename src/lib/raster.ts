// Writing and reading pictures for the Remove object and Style tabs, by the wasm package in its own small worker (no ONNX Runtime).
import { RpcClient, type RpcResult, type RpcWorkerLike } from "../rpc/client";

let client: RpcClient | null = null;
const raster = () => (client ??= new RpcClient(() => new Worker(new URL("./raster.worker.ts", import.meta.url), { type: "module" }) as unknown as RpcWorkerLike));

/** A PNG with exactly these straight-alpha pixels (the browser's canvas would round see-through ones). */
export function encodePng(rgba: Uint8ClampedArray, width: number, height: number): Promise<RpcResult<Blob>> {
  const copy = rgba.slice(); // the caller's pixels stay usable
  return raster().call<Blob>("png", { rgba: copy, width, height }, [copy.buffer]);
}

/** A picture the browser cannot read, as a PNG by the converter. */
export const decodeToPng = (file: Blob): Promise<RpcResult<Blob>> => raster().call<Blob>("decode", { file });
