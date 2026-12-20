import { describe, expect, it } from "vitest";
import { memoryStores } from "./engine";
import { readSplatPly, writeSplatPly, type Splats } from "../splat/ply";
import { runJob } from "./engine";
import { splatCleanupJob } from "./splatCleanupJob";

function blob(n: number, far: number): Splats {
  const total = n + far;
  const s: Splats = { count: total, position: new Float32Array(total * 3), scale: new Float32Array(total * 3).fill(Math.log(0.02)), rotation: new Float32Array(total * 4), opacity: new Float32Array(total).fill(2), dc: new Float32Array(total * 3), restCount: 0, rest: new Float32Array(0) };
  for (let i = 0; i < n; i++) s.position.set([(i % 10) * 0.05, (Math.floor(i / 10) % 10) * 0.05, Math.floor(i / 100) * 0.05], i * 3);
  for (let i = 0; i < far; i++) s.position.set([20 + i * 3, 0, 0], (n + i) * 3);
  return s;
}

describe("splatCleanupJob", () => {
  it("runs parse and clean through the engine and leaves a smaller valid ply", async () => {
    const input = writeSplatPly(blob(500, 6));
    const { store, meta } = memoryStores();
    const events: string[] = [];
    const rec = await runJob(splatCleanupJob("c1", input, { voxel: 0.1, minComponentShare: 0.05 }), { store, meta, onEvent: (e) => e.type === "step" && e.state === "succeeded" && events.push(e.step) });
    expect(rec.state).toBe("succeeded");
    expect(events).toEqual(["parse", "clean"]);
    const out = readSplatPly((await store.get("c1", "clean"))!);
    expect(out.count).toBe(500);
  });
  it("fails with a closed code on a file that is not a ply", async () => {
    const { store, meta } = memoryStores();
    const rec = await runJob(splatCleanupJob("c2", new TextEncoder().encode("hello"), {}), { store, meta });
    expect(rec.state).toBe("failed");
    expect(rec.error).toBe("ply_invalid");
  });
});
