import { describe, expect, it } from "vitest";
import type { TrainFrame } from "../splat/trainProtocol";
import { runJob, memoryStores } from "./engine";
import { HQ_KIND, hqJob, packFrames, unpackFrames, type HqDriver } from "./hqJob";

const frame = (i: number): TrainFrame => ({ name: `frame-${String(i).padStart(3, "0")}.jpg`, jpeg: new Blob([new Uint8Array([i, 1, 2])]), mask: new Blob([new Uint8Array([i, 9])]) });
const frames = Array.from({ length: 10 }, (_, i) => frame(i + 1));

/** A driver that records what it was asked, and can be told to fail. */
function fakeDriver(opts: { registered?: number; failTrain?: string[] } = {}) {
  const calls: string[] = [];
  const failTrain = [...(opts.failTrain ?? [])];
  let loadedNames: string[] = [];
  let recon: Uint8Array | null = null;
  const d: HqDriver = {
    async load(fs) {
      calls.push(`load:${fs.length}`);
      loadedNames = fs.map((f) => f.name);
    },
    async solve(onProgress) {
      calls.push("solve");
      onProgress(1);
      return { recon: Uint8Array.of(7, 7, 7), registered: opts.registered ?? 10, total: 10, coverage: { arcDeg: 200, elevationSpreadDeg: 12, up: [0.1, -0.99, 0.05], verdict: "partial" } };
    },
    async useRecon(bytes) {
      calls.push(`useRecon:${bytes.length}`);
      recon = bytes;
    },
    async train(preset, onProgress) {
      calls.push(`train:${preset}`);
      const code = failTrain.shift();
      if (code) throw Object.assign(new Error(code), { code });
      onProgress(0.5);
      expect(loadedNames.length).toBe(10);
      expect(recon ?? Uint8Array.of(7, 7, 7)).toBeTruthy();
      return Uint8Array.of(0x70, 0x6c, 0x79);
    },
    async restart() {
      calls.push("restart");
      loadedNames = [];
      recon = null;
    },
  };
  return { d, calls };
}

describe("packFrames / unpackFrames", () => {
  it("round-trips the frames with their names, pictures and masks", async () => {
    const back = await unpackFrames(await packFrames(frames));
    expect(back.map((f) => f.name)).toEqual(frames.map((f) => f.name));
    expect([...new Uint8Array(await back[2]!.jpeg.arrayBuffer())]).toEqual([3, 1, 2]);
    expect([...new Uint8Array(await back[2]!.mask.arrayBuffer())]).toEqual([3, 9]);
  });
  it("refuses a checkpoint that is not a frame list", async () => {
    await expect(unpackFrames(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).rejects.toThrow("pack_corrupt");
  });
});

describe("hqJob", () => {
  it("runs frames, camera solve and training in order, and the last checkpoint is the splat", async () => {
    const { store, meta } = memoryStores();
    const { d, calls } = fakeDriver();
    const rec = await runJob(hqJob({ id: "j1", preset: "draft", frames, driver: d }), { store, meta });
    expect(rec.kind).toBe(HQ_KIND);
    expect(rec.state).toBe("succeeded");
    expect(calls).toEqual(["load:10", "solve", "train:draft"]);
    expect([...(await store.get("j1", "train"))!]).toEqual([0x70, 0x6c, 0x79]);
  });
  it("stops with no_poses when too few frames found their camera, keeping the frames for another try", async () => {
    const { store, meta } = memoryStores();
    const { d, calls } = fakeDriver({ registered: 5 });
    const rec = await runJob(hqJob({ id: "j2", preset: "draft", frames, driver: d }), { store, meta });
    expect(rec.state).toBe("failed");
    expect(rec.error).toBe("no_poses");
    expect(calls).toEqual(["load:10", "solve"]);
    expect(await store.get("j2", "frames")).toBeDefined();
    expect(await store.get("j2", "solve")).toBeUndefined();
  });
  it("goes on with a warning when between 8 cameras and 90 % were found, and the solve checkpoint says how many", async () => {
    const { store, meta } = memoryStores();
    const { d } = fakeDriver({ registered: 8 });
    const rec = await runJob(hqJob({ id: "j3", preset: "draft", frames, driver: d }), { store, meta });
    expect(rec.state).toBe("succeeded");
    const { readSolveSummary } = await import("./hqJob");
    expect(readSolveSummary((await store.get("j3", "solve"))!)).toEqual({ registered: 8, total: 10, coverage: { arcDeg: 200, elevationSpreadDeg: 12, up: [0.1, -0.99, 0.05], verdict: "partial" } });
  });
  it("resumes after a reload from the checkpoints alone: the frames come from the store, the solve is not repeated", async () => {
    const { store, meta } = memoryStores();
    const first = fakeDriver({ failTrain: ["internal"] });
    const failed = await runJob(hqJob({ id: "j4", preset: "draft", frames, driver: first.d }), { store, meta });
    expect(failed.state).toBe("failed");
    expect(first.calls).toEqual(["load:10", "solve", "train:draft"]);

    // a new page: no frames in memory, a new driver
    const second = fakeDriver();
    const rec = await runJob(hqJob({ id: "j4", preset: "draft", driver: second.d }), { store, meta });
    expect(rec.state).toBe("succeeded");
    expect(second.calls).toHaveLength(3);
    expect(second.calls[0]).toBe("load:10");
    expect(second.calls[1]).toMatch(/^useRecon:\d+$/);
    expect(second.calls[2]).toBe("train:draft");
  });
  it("retries training once on a lost GPU with a fresh worker, reloading the frames and the cameras", async () => {
    const { store, meta } = memoryStores();
    const { d, calls } = fakeDriver({ failTrain: ["gpu_lost"] });
    const rec = await runJob(hqJob({ id: "j5", preset: "draft", frames, driver: d }), { store, meta });
    expect(rec.state).toBe("succeeded");
    expect(calls[0]).toBe("load:10");
    expect(calls).toContain("restart");
    const afterRestart = calls.slice(calls.indexOf("restart") + 1);
    expect(afterRestart[0]).toBe("load:10");
    expect(afterRestart[1]!.startsWith("useRecon:")).toBe(true);
    expect(afterRestart.at(-1)).toBe("train:draft");
  });
  it("fails with frames_missing when asked to resume a job whose frames are gone", async () => {
    const { store, meta } = memoryStores();
    const { d } = fakeDriver();
    const rec = await runJob(hqJob({ id: "j6", preset: "draft", driver: d }), { store, meta });
    expect(rec.state).toBe("failed");
    expect(rec.error).toBe("frames_missing");
  });
});
