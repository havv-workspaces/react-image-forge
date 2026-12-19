import { describe, expect, it } from "vitest";
import { memoryBlobs } from "../storage/memory";
import { runJob, recoverInterrupted, type StepDef } from "./engine";
import { blobCheckpointStore, blobMetaStore, removeJobFiles } from "./stores";

const enc = (s: string) => new TextEncoder().encode(s);
const step = (id: string, deps: string[], v: string): StepDef => ({ id, deps, run: async () => enc(v) });

describe("blob-backed job stores", () => {
  it("keeps checkpoints and the record under jobs/<id>/ in the shared file store", async () => {
    const blobs = memoryBlobs();
    const store = blobCheckpointStore(blobs);
    const meta = blobMetaStore(blobs);
    await runJob({ id: "j1", kind: "k", key: "x", steps: [step("a", [], "A"), step("b", ["a"], "B")] }, { store, meta });
    expect([...blobs.paths()].sort()).toEqual(["jobs/j1/job.json", "jobs/j1/s-a", "jobs/j1/s-b"]);
    expect(new TextDecoder().decode((await store.get("j1", "b"))!)).toBe("B");
    expect((await meta.load("j1"))!.state).toBe("succeeded");
    expect(await store.get("j1", "zzz")).toBeUndefined();
    expect(await meta.load("nope")).toBeUndefined();
  });

  it("lists jobs, survives a 'reload' (new store objects over the same files) and resumes", async () => {
    const blobs = memoryBlobs();
    let boom = true;
    const spec = () => ({
      id: "j2", kind: "k", key: "x",
      steps: [step("a", [], "A"), { id: "b", deps: ["a"], run: async () => { if (boom) throw Object.assign(new Error("x"), { code: "corrupt" }); return enc("B"); } } as StepDef],
    });
    const first = await runJob(spec(), { store: blobCheckpointStore(blobs), meta: blobMetaStore(blobs) });
    expect(first.state).toBe("failed");
    boom = false;
    const again = await runJob(spec(), { store: blobCheckpointStore(blobs), meta: blobMetaStore(blobs) });
    expect(again.state).toBe("succeeded");
    expect((await blobMetaStore(blobs).list()).map((r) => r.id)).toEqual(["j2"]);
  });

  it("marks a job left running as interrupted", async () => {
    const blobs = memoryBlobs();
    const meta = blobMetaStore(blobs);
    await meta.save({ id: "j3", kind: "k", key: "x", state: "running", steps: { a: { state: "running", attempt: 1 } } });
    expect(await recoverInterrupted(meta, async () => false)).toEqual(["j3"]);
    expect((await meta.load("j3"))!.steps.a!.state).toBe("pending");
  });

  it("refuses ids that could leave the folder, and removes a whole job", async () => {
    const blobs = memoryBlobs();
    const store = blobCheckpointStore(blobs);
    await expect(store.put("../x", "a", enc("1"))).rejects.toThrow(/bad_path/);
    await expect(store.put("j", "a/b", enc("1"))).rejects.toThrow(/bad_path/);
    await store.put("j4", "a", enc("1"));
    await removeJobFiles(blobs, "j4");
    expect([...blobs.paths()]).toEqual([]);
  });
});
