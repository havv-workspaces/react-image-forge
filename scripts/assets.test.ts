import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { selectAssets } from "./assets.mjs";

const H = "a".repeat(64);
const TAG = "v0.2.0";
const names = { wasm: `image-forge-wasm-${TAG}.tgz`, worker: `image-forge-worker-${TAG}.tgz`, provenance: `image-forge-provenance-${TAG}.tgz`, avif: `image-forge-avif-${TAG}.tgz`, avifMt: `image-forge-avif-mt-${TAG}.tgz` };
const pins = (...n: string[]) => new Map(n.map((x) => [x, H]));

describe("selectAssets", () => {
  it("takes wasm and worker, plus the provenance package when it is pinned", () => {
    const sel = selectAssets(TAG, pins(names.wasm, names.worker, names.provenance), { wasmOnly: false });
    expect(sel.map((s: { name: string }) => s.name)).toEqual([names.wasm, names.worker, names.provenance]);
    expect(sel.map((s: { dir: string }) => s.dir)).toEqual(["wasm", "worker", "provenance"]);
  });

  it("takes the AVIF package too when it is pinned (releases that split the encoder out)", () => {
    const sel = selectAssets(TAG, pins(names.wasm, names.worker, names.provenance, names.avif), { wasmOnly: false });
    expect(sel.map((s: { dir: string }) => s.dir)).toEqual(["wasm", "worker", "provenance", "avif"]);
    const wasmOnly = selectAssets(TAG, pins(names.wasm, names.avif), { wasmOnly: true });
    expect(wasmOnly.map((s: { dir: string }) => s.dir)).toEqual(["wasm", "avif"]);
  });

  it("takes the threads AVIF package into vendor/avif-mt only when it is pinned", () => {
    const all = selectAssets(TAG, pins(names.wasm, names.worker, names.avif, names.avifMt), { wasmOnly: false });
    expect(all.map((s: { dir: string }) => s.dir)).toEqual(["wasm", "worker", "avif", "avif-mt"]);
    const without = selectAssets(TAG, pins(names.wasm, names.worker, names.avif), { wasmOnly: false });
    expect(without.map((s: { dir: string }) => s.dir)).toEqual(["wasm", "worker", "avif"]);
    const wasmOnly = selectAssets(TAG, pins(names.wasm, names.avifMt), { wasmOnly: true });
    expect(wasmOnly.map((s: { dir: string }) => s.dir)).toEqual(["wasm", "avif-mt"]);
  });

  it("an older release without the provenance asset still works", () => {
    const sel = selectAssets("v0.1.0", pins("image-forge-wasm-v0.1.0.tgz", "image-forge-worker-v0.1.0.tgz"), { wasmOnly: false });
    expect(sel).toHaveLength(2);
  });

  it("--wasm-only takes the two browser packages and no worker", () => {
    const sel = selectAssets(TAG, pins(names.wasm, names.worker, names.provenance), { wasmOnly: true });
    expect(sel.map((s: { dir: string }) => s.dir)).toEqual(["wasm", "provenance"]);
  });

  it("refuses when a required asset is not pinned", () => {
    expect(() => selectAssets(TAG, pins(names.wasm), { wasmOnly: false })).toThrow(/worker/);
    expect(() => selectAssets(TAG, pins(names.worker), { wasmOnly: true })).toThrow(/wasm/);
  });
});
