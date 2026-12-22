import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ORT_FILES, ortAssets } from "@workspaces/shared/vite";

const MAX = 25 * 1024 * 1024;

describe("self-hosted ONNX Runtime files", () => {
  const assets = ortAssets(path.resolve("node_modules/onnxruntime-web/dist"));

  it("ships the JSPI build (WebGPU + wasm) and the plain wasm build (CPU) with their loaders", () => {
    expect(assets.map((a) => a.fileName).sort()).toEqual(
      [
        "ort/ort.jspi.min.mjs",
        "ort/ort-wasm-simd-threaded.jspi.mjs",
        "ort/ort-wasm-simd-threaded.jspi.wasm",
        "ort/ort.wasm.min.mjs",
        "ort/ort-wasm-simd-threaded.mjs",
        "ort/ort-wasm-simd-threaded.wasm",
      ].sort(),
    );
    expect(ORT_FILES).toHaveLength(6);
  });

  it("keeps every served file under the 25 MiB platform limit (the asyncify and jsep builds would not)", () => {
    for (const a of assets) expect(a.source.length, a.fileName).toBeLessThan(MAX);
    expect(assets.some((a) => /asyncify|jsep/.test(a.fileName))).toBe(false);
  });

  it("does not ship source maps", () => {
    expect(assets.some((a) => a.fileName.endsWith(".map"))).toBe(false);
  });

  it("fails loudly when a file is missing, instead of shipping a build that cannot run", () => {
    expect(() => ortAssets(path.resolve("node_modules/does-not-exist"))).toThrow(/onnxruntime-web/);
  });

  it("the runtime package is pinned to one exact version", () => {
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    expect(pkg.dependencies["onnxruntime-web"]).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
