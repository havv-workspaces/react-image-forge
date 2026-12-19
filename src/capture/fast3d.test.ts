import { describe, expect, it } from "vitest";
import { makeFast3d, nextBatchSize, type Fast3dDeps, type Stage } from "./fast3d";

const N = 24;
/** A ball in the middle of the grid, as the density the model would give. */
function ballGrid(n: number, radius: number) {
  const density = new Float32Array(n ** 3);
  const c = (n - 1) / 2;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) density[(i * n + j) * n + k] = 25 + (radius - Math.hypot(i - c, j - c, k - c)) * 10;
  return { density, color: new Uint8Array(n ** 3 * 3).fill(180) };
}

function fakes(over: Partial<Fast3dDeps> = {}) {
  const calls: string[] = [];
  const stages: Stage[] = [];
  const deps: Fast3dDeps = {
    decode: async () => (calls.push("decode"), { rgba: new Uint8ClampedArray(64 * 48 * 4).fill(200), width: 64, height: 48 }),
    cutout: async (img) => {
      calls.push("cutout");
      const a = new Uint8Array(img.width * img.height);
      for (let y = 12; y < 36; y++) for (let x = 16; x < 48; x++) a[y * img.width + x] = 255;
      return a;
    },
    releaseBackground: async () => void calls.push("releaseBackground"),
    triplane: async () => (calls.push("triplane"), new Float32Array(3 * 40 * 64 * 64)),
    grid: async (_t, n) => (calls.push("grid"), ballGrid(n, n * 0.3)),
    onStage: (s) => {
      if (stages[stages.length - 1] !== s) stages.push(s);
    },
    ...over,
  };
  return { deps, calls, stages };
}

describe("makeFast3d", () => {
  it("runs the steps in order, frees the background model before the 3D model, and returns a glb", async () => {
    const { deps, calls, stages } = fakes();
    const r = await makeFast3d(new Blob(["x"]), deps, { gridSize: N });
    expect(calls).toEqual(["decode", "cutout", "releaseBackground", "triplane", "grid"]);
    expect(stages).toEqual(["decode", "cutout", "triplane", "grid", "mesh"]);
    expect(String.fromCharCode(...r.glb.subarray(0, 4))).toBe("glTF");
    expect(r.stats.vertices).toBeGreaterThan(100);
    expect(r.stats.faces).toBeGreaterThan(100);
    expect(r.stats.gridSize).toBe(N);
    expect(r.preview).toHaveLength(512 * 512 * 4);
  });
  it("reports how many separate pieces the model has, so the page can warn about a second object", async () => {
    const { deps } = fakes({
      grid: async (_t, n) => {
        const g = ballGrid(n, n * 0.2);
        // a second, separate ball in the other corner of the grid
        const c2 = n - 6;
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
          const d = 25 + (4 - Math.hypot(i - c2, j - c2, k - c2)) * 10;
          if (d > g.density[(i * n + j) * n + k]!) g.density[(i * n + j) * n + k] = d;
        }
        return g;
      },
    });
    const r = await makeFast3d(new Blob(["x"]), deps, { gridSize: N });
    expect(r.stats.parts).toBe(2);
    expect((await makeFast3d(new Blob(["x"]), fakes().deps, { gridSize: N })).stats.parts).toBe(1);
  });
  it("stands the model up: y runs from 0 and the largest side is 1", async () => {
    const { deps } = fakes();
    const r = await makeFast3d(new Blob(["x"]), deps, { gridSize: N });
    expect(r.stats.size.every((s) => s <= 1 + 1e-6)).toBe(true);
    expect(Math.max(...r.stats.size)).toBeCloseTo(1, 4);
  });
  it("stops with no_subject before any 3D work when the cut-out is empty", async () => {
    const { deps, calls } = fakes({ cutout: async (img) => new Uint8Array(img.width * img.height) });
    await expect(makeFast3d(new Blob(["x"]), deps, { gridSize: N })).rejects.toThrow("no_subject");
    expect(calls).not.toContain("triplane");
  });
  it("stops with empty_mesh when the density never crosses the threshold", async () => {
    const { deps } = fakes({ grid: async (_t, n) => ({ density: new Float32Array(n ** 3), color: new Uint8Array(n ** 3 * 3) }) });
    await expect(makeFast3d(new Blob(["x"]), deps, { gridSize: N })).rejects.toThrow("empty_mesh");
  });
  it("stops at once when aborted, and says so", async () => {
    const ac = new AbortController();
    const { deps, calls } = fakes({
      cutout: async (img) => {
        ac.abort();
        return new Uint8Array(img.width * img.height).fill(255);
      },
      signal: ac.signal,
    });
    await expect(makeFast3d(new Blob(["x"]), deps, { gridSize: N })).rejects.toThrow("aborted");
    expect(calls).not.toContain("triplane");
  });
  it("lets a failure of a step through unchanged", async () => {
    const { deps } = fakes({ triplane: async () => Promise.reject(new Error("gpu_lost")) });
    await expect(makeFast3d(new Blob(["x"]), deps, { gridSize: N })).rejects.toThrow("gpu_lost");
  });
});

describe("nextBatchSize", () => {
  it("halves when a batch took longer than 100 ms, never below 16384, and never grows again", () => {
    expect(nextBatchSize(131072, 150)).toBe(65536);
    expect(nextBatchSize(65536, 101)).toBe(32768);
    expect(nextBatchSize(16384, 500)).toBe(16384);
  });
  it("keeps the size while batches are quick", () => {
    expect(nextBatchSize(131072, 20)).toBe(131072);
    expect(nextBatchSize(131072, 100)).toBe(131072);
  });
});
