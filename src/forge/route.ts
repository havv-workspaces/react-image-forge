import type { ConvertOptions, Path } from "./types";

export function choosePath(srcFormat: string, opts: ConvertOptions, lossyWebpSupported: boolean): Path {
  if (srcFormat === "avif") return "browser_decode";
  if (opts.target === "webp" && opts.quality < 100 && lossyWebpSupported) return "webp_lossy";
  return "wasm";
}
