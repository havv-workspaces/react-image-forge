// Serves ONNX Runtime Web from our own origin (no CDN, ever): copies the files the app can load into dist/ort/.
// Two builds, picked at runtime by the AI worker: the JSPI build runs WebGPU and wasm in browsers with
// JSPI (Chromium); the plain wasm build is the CPU fallback everywhere else. The `jsep` and `asyncify` builds are
// left out on purpose: each is over 25 MiB, the most one served file may have on the platform.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

export const ORT_FILES = [
  "ort.jspi.min.mjs",
  "ort-wasm-simd-threaded.jspi.mjs",
  "ort-wasm-simd-threaded.jspi.wasm",
  "ort.wasm.min.mjs",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
] as const;

export interface OrtAsset {
  fileName: string;
  source: Uint8Array;
}

export function ortAssets(distDir: string): OrtAsset[] {
  return ORT_FILES.map((name) => {
    const file = path.join(distDir, name);
    if (!fs.existsSync(file)) throw new Error(`onnxruntime-web: ${name} not found in ${distDir} (is the package installed, and is it the pinned version?)`);
    return { fileName: `ort/${name}`, source: fs.readFileSync(file) };
  });
}

export function ortPlugin(): Plugin {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "node_modules/onnxruntime-web/dist");
  return {
    name: "self-hosted-onnxruntime",
    apply: "build",
    generateBundle() {
      for (const a of ortAssets(dist)) this.emitFile({ type: "asset", fileName: a.fileName, source: a.source });
    },
  };
}
