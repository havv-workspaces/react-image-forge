import type { ConvertOptions, Path } from "./types";

export function choosePath(srcFormat: string, opts: ConvertOptions, lossyWebpSupported: boolean): Path {
  if (srcFormat === "avif") return "browser_decode";
  if (opts.target === "webp" && lossyWebpSupported && (opts.quality < 100 || opts.targetBytes !== undefined)) return "webp_lossy";
  return "wasm";
}
