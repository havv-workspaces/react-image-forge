import { isFetching as fetching } from "./jobsState";
import { describe, expect, it, vi } from "vitest";
import { aiJobsReducer, revokeResults, type AiJob } from "./jobsState";

const file = (name: string) => new File(["x"], name, { type: "image/png" });
const result = (url: string) => ({ blob: new Blob(["r"]), url, name: "r.png", bytes: 1, width: 2, height: 2 });
const added = (names: string[], kind: "removeBg" | "upscale2" | "upscale4" = "removeBg", choice?: "quality" | "fast"): AiJob[] =>
  aiJobsReducer([], { type: "add", files: names.map(file), kind, choice });

describe("aiJobsReducer", () => {
  it("add creates one queued job per file, in order, with unique ids", () => {
    const jobs = added(["a.png", "b.png"], "upscale2");
    expect(jobs.map((j) => [j.file.name, j.kind, j.status])).toEqual([["a.png", "upscale2", "queued"], ["b.png", "upscale2", "queued"]]);
    expect(new Set(jobs.map((j) => j.id)).size).toBe(2);
  });

  it("remembers the model choice of a background job", () => {
    expect(added(["a.png"], "removeBg", "fast")[0]!.choice).toBe("fast");
  });

  it("walks a job through download, run and done", () => {
    let jobs = added(["a.png"]);
    const id = jobs[0]!.id;
    jobs = aiJobsReducer(jobs, { type: "start", id });
    expect(jobs[0]!.status).toBe("download");
    jobs = aiJobsReducer(jobs, { type: "downloading", id, loaded: 5, total: 10, cached: false });
    expect(jobs[0]).toMatchObject({ status: "download", downloaded: { loaded: 5, total: 10, cached: false } });
    jobs = aiJobsReducer(jobs, { type: "downloading", id, loaded: 10, total: 10, cached: true });
    expect(jobs[0]).toMatchObject({ downloaded: { cached: true } });
    jobs = aiJobsReducer(jobs, { type: "running", id, mode: "gpu" });
    jobs = aiJobsReducer(jobs, { type: "progress", id, fraction: 0.4 });
    expect(jobs[0]).toMatchObject({ status: "run", progress: 0.4, mode: "gpu" });
    jobs = aiJobsReducer(jobs, { type: "finish", id, result: result("blob:1") });
    expect(jobs[0]).toMatchObject({ status: "done", progress: 1 });
    expect(jobs[0]!.result!.url).toBe("blob:1");
  });

  it("progress only advances a job that is running and never goes backwards", () => {
    let jobs = added(["a.png"]);
    const id = jobs[0]!.id;
    expect(aiJobsReducer(jobs, { type: "progress", id, fraction: 0.5 })).toBe(jobs); // queued: ignored
    jobs = aiJobsReducer(aiJobsReducer(jobs, { type: "start", id }), { type: "running", id, mode: "cpu" });
    jobs = aiJobsReducer(jobs, { type: "progress", id, fraction: 0.6 });
    jobs = aiJobsReducer(jobs, { type: "progress", id, fraction: 0.3 });
    expect(jobs[0]!.progress).toBe(0.6);
    expect(aiJobsReducer(jobs, { type: "progress", id: "nope", fraction: 1 })).toBe(jobs);
  });

  it("fail keeps the code; a cancelled job never receives a result or a failure afterwards", () => {
    let jobs = added(["a.png", "b.png"]);
    const [a, b] = [jobs[0]!.id, jobs[1]!.id];
    jobs = aiJobsReducer(jobs, { type: "fail", id: a, code: "ai_too_large" });
    expect(jobs[0]).toMatchObject({ status: "error", code: "ai_too_large" });
    jobs = aiJobsReducer(jobs, { type: "start", id: b });
    jobs = aiJobsReducer(jobs, { type: "cancel", id: b });
    expect(jobs[1]!.status).toBe("cancelled");
    jobs = aiJobsReducer(jobs, { type: "finish", id: b, result: result("blob:late") });
    jobs = aiJobsReducer(jobs, { type: "fail", id: b, code: "ai_failed" });
    expect(jobs[1]).toMatchObject({ status: "cancelled" });
    expect(jobs[1]!.result).toBeUndefined();
  });

  it("cancel does not touch a finished job", () => {
    let jobs = added(["a.png"]);
    const id = jobs[0]!.id;
    jobs = aiJobsReducer(aiJobsReducer(jobs, { type: "start", id }), { type: "finish", id, result: result("blob:1") });
    expect(aiJobsReducer(jobs, { type: "cancel", id })[0]!.status).toBe("done");
  });

  it("clear with ids drops only those jobs", () => {
    const jobs = added(["a.png", "b.png", "c.png"]);
    expect(aiJobsReducer(jobs, { type: "clear", ids: [jobs[0]!.id, jobs[2]!.id] }).map((j) => j.file.name)).toEqual(["b.png"]);
  });

  it("remove and clear drop jobs", () => {
    const jobs = added(["a.png", "b.png", "c.png"]);
    expect(aiJobsReducer(jobs, { type: "remove", id: jobs[1]!.id }).map((j) => j.file.name)).toEqual(["a.png", "c.png"]);
    expect(aiJobsReducer(jobs, { type: "clear" })).toEqual([]);
  });
});

describe("revokeResults", () => {
  it("revokes exactly the blob URLs of the jobs it is given", () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const jobs = added(["a.png", "b.png"]).map((j, i) => (i === 0 ? { ...j, status: "done" as const, result: result("blob:keep-me-not") } : j));
    revokeResults(jobs);
    expect(revoke.mock.calls).toEqual([["blob:keep-me-not"]]);
    revoke.mockRestore();
  });
});

describe("isFetching", () => {
  const job = (over: object) => ({ id: "a1", file: new File(["x"], "a.png"), kind: "removeBg" as const, status: "download" as const, progress: 0, ...over });
  it("is true only for a job that is itself downloading a model: stopping any other must purge nothing", () => {
    expect(fetching(job({}))).toBe(false); // waiting behind another job: no progress yet
    expect(fetching(job({ downloaded: { loaded: 1, total: 9, cached: false } }))).toBe(true);
    expect(fetching(job({ downloaded: { loaded: 9, total: 9, cached: true } }))).toBe(false);
    expect(fetching(job({ status: "run", downloaded: { loaded: 9, total: 9, cached: false } }))).toBe(false);
    expect(fetching(job({ status: "queued" }))).toBe(false);
    expect(fetching(undefined)).toBe(false);
  });
});
