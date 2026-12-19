import { describe, expect, it } from "vitest";
import { memoryBlobs } from "../storage/memory";
import { autoCleanupOptions } from "../splat/cleanup";
import { readSplatPly, writeSplatPly, type Splats } from "../splat/ply";
import { cleanSplatFile } from "./runSplatCleanup";

function scene(): Splats {
  const n = 8200;
  const s: Splats = { count: n, position: new Float32Array(n * 3), scale: new Float32Array(n * 3).fill(Math.log(0.004)), rotation: new Float32Array(n * 4), opacity: new Float32Array(n).fill(3), dc: new Float32Array(n * 3), restCount: 0, rest: new Float32Array(0) };
  for (let i = 0; i < 8000; i++) s.position.set([(i % 20) * 0.01, (Math.floor(i / 20) % 20) * 0.01, Math.floor(i / 400) * 0.01], i * 3);
  for (let i = 8000; i < 8100; i++) s.opacity[i] = -6; // haze
  for (let i = 8100; i < 8110; i++) s.position.set([30 + i, 0, 0], i * 3); // floaters, far away
  for (let i = 8110; i < n; i++) s.position.set([0.1, 0.1, 0.1], i * 3);
  return s;
}

describe("autoCleanupOptions", () => {
  it("derives a box, a part size and a size limit from the splats themselves", () => {
    const o = autoCleanupOptions(scene());
    expect(o.box).toBeDefined();
    expect(o.voxel!).toBeGreaterThan(0);
    expect(o.minOpacity!).toBeGreaterThan(0);
    expect(Number.isFinite(o.maxScale!)).toBe(true);
  });
});

describe("cleanSplatFile", () => {
  it("cleans through the job engine, leaves no job files behind, and returns a valid ply", async () => {
    const blobs = memoryBlobs();
    const out = await cleanSplatFile(writeSplatPly(scene()), blobs);
    const s = readSplatPly(out);
    expect(s.count).toBeLessThan(8200);
    expect(s.count).toBeGreaterThan(8000);
    expect([...blobs.paths()]).toEqual([]);
  });
  it("throws the closed code of the failed step", async () => {
    await expect(cleanSplatFile(new TextEncoder().encode("nope"), memoryBlobs())).rejects.toThrow("ply_invalid");
  });
});
