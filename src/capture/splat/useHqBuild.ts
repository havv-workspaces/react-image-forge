import { useCallback, useEffect, useRef, useState } from "react";
import { recoverInterrupted, runJob, type JobEvent, type JobRecord } from "../jobs/engine";
import { HQ_KIND, hqJob, readSolveSummary } from "../jobs/hqJob";
import { jobIsHeld, withJobLock, type JobLocksLike } from "../jobs/jobLock";
import { blobCheckpointStore, blobMetaStore, removeJobFiles } from "../jobs/stores";
import { storageSupported } from "../storage/browser";
import { memoryBlobs } from "../storage/memory";
import { opfsBlobs } from "../storage/opfs";
import type { BlobStore } from "../storage/types";
import type { MaskedFrame } from "../video/useFrameMasks";
import type { OrbitCoverage } from "./orbitCoverage";
import { readSplatPly } from "./ply";
import { createHqDriver, type HqWorkerLike } from "./hqDriver";
import type { TrainPreset } from "./trainPlan";

export interface HqResult {
  ply: Uint8Array;
  frames: number;
  registered: number;
  splats: number;
  /** How much of a circle the cameras went around the object (missing in builds saved before it was measured). */
  coverage?: OrbitCoverage;
  /** Seconds each step took in this run (empty when the build is opened from the saved ones). */
  seconds: Partial<Record<"frames" | "solve" | "train", number>>;
}
export type HqState =
  | { status: "idle" }
  | { status: "running"; jobId: string; step: string; overall: number; waiting: boolean; iter?: number; splats?: number; preset: TrainPreset; coverage?: OrbitCoverage }
  | { status: "done"; jobId: string; result: HqResult }
  | { status: "failed"; jobId: string; code: string };
/** A build kept in this browser: finished (open it) or cut off (resume it). */
export interface SavedBuild {
  id: string;
  state: JobRecord["state"];
  preset: TrainPreset;
  /** Steps with a checkpoint, of three. */
  stepsDone: number;
  startedAt: number;
}

let memory: BlobStore | null = null;
const blobs = (): BlobStore => (storageSupported() ? opfsBlobs() : (memory ??= memoryBlobs()));
const locks = (): JobLocksLike | undefined => (typeof navigator !== "undefined" ? (navigator.locks as unknown as JobLocksLike | undefined) : undefined);
const defaultWorker = (): HqWorkerLike => new Worker(new URL("./train.worker.ts", import.meta.url), { type: "module" }) as unknown as HqWorkerLike;

const presetOf = (key: string): TrainPreset => (key.endsWith(":high") ? "high" : "draft");
const newId = () => `hq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const startedAt = (id: string) => parseInt(id.split("-")[1] ?? "", 36) || 0;

async function listBuilds(): Promise<SavedBuild[]> {
  const meta = blobMetaStore(blobs());
  await recoverInterrupted(meta, (id) => jobIsHeld(locks(), id));
  const out: SavedBuild[] = [];
  for (const r of await meta.list()) {
    if (r.kind !== HQ_KIND) continue;
    out.push({ id: r.id, state: r.state, preset: presetOf(r.key), stepsDone: Object.values(r.steps).filter((s) => s.state === "succeeded").length, startedAt: startedAt(r.id) });
  }
  return out.sort((a, b) => b.startedAt - a.startedAt);
}

/** The high-quality build as an engine job with checkpoints in this browser's storage; also lists, opens, resumes and discards saved ones. */
export function useHqBuild() {
  const [state, setState] = useState<HqState>({ status: "idle" });
  const [saved, setSaved] = useState<SavedBuild[]>([]);
  const abort = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => setSaved(await listBuilds().catch(() => [])), []);
  useEffect(() => {
    void refresh();
    return () => abort.current?.abort();
  }, [refresh]);

  const run = useCallback(
    async (id: string, preset: TrainPreset, kept?: readonly MaskedFrame[]) => {
      abort.current?.abort();
      const ac = new AbortController();
      abort.current = ac;
      const store = blobs();
      const cp = blobCheckpointStore(store);
      const meta = blobMetaStore(store);
      let step = "frames";
      let detail: { iter?: number; splats?: number } = {};
      let waiting = false;
      let overall = 0;
      let coverage: OrbitCoverage | undefined;
      const seconds: HqResult["seconds"] = {};
      const began: Record<string, number> = {};
      const push = () => !ac.signal.aborted && setState({ status: "running", jobId: id, step, overall, waiting, preset, ...detail, ...(coverage ? { coverage } : {}) });
      const driver = createHqDriver(defaultWorker, {
        signal: ac.signal,
        onWaiting: () => {
          waiting = true;
          push();
        },
        onDetail: (d) => {
          waiting = false;
          detail = { iter: d.iter, splats: d.splats };
        },
      });
      const frames = kept?.map((k) => ({ name: `frame-${String(k.frame.index + 1).padStart(3, "0")}.jpg`, jpeg: k.frame.jpeg, mask: k.mask }));
      push();
      try {
        const rec = await withJobLock(locks(), id, () =>
          runJob(hqJob({ id, preset, frames, driver }), {
            store: cp,
            meta,
            signal: ac.signal,
            onEvent: (e: JobEvent) => {
              if (e.type === "step") {
                step = e.step;
                if (e.state === "running") began[e.step] = e.ts;
                else if (e.state === "succeeded") {
                  if (began[e.step] !== undefined) seconds[e.step as keyof HqResult["seconds"]] = Math.round((e.ts - began[e.step]!) / 100) / 10;
                  if (e.step === "solve") {
                    // known as soon as the cameras are found: the user can stop before the training if the video went round only part of the object
                    void cp.get(id, "solve").then((b) => {
                      coverage = b ? readSolveSummary(b).coverage : undefined;
                      push();
                    }).catch(() => undefined);
                  }
                }
              } else if (e.type === "progress") {
                overall = e.overall;
                waiting = false;
              }
              push();
            },
          }),
        );
        if (ac.signal.aborted) return;
        if (rec.state !== "succeeded") return setState({ status: "failed", jobId: id, code: rec.state === "cancelled" ? "aborted" : (rec.error ?? "ai_failed") });
        const ply = (await cp.get(id, "train"))!;
        const { registered, total, coverage: cov } = readSolveSummary((await cp.get(id, "solve"))!);
        setState({ status: "done", jobId: id, result: { ply, frames: total, registered, splats: readSplatPly(ply).count, seconds, ...(cov ? { coverage: cov } : {}) } });
      } catch (e) {
        if (!ac.signal.aborted) setState({ status: "failed", jobId: id, code: e instanceof Error && e.message === "job_busy" ? "job_busy" : "ai_failed" });
      } finally {
        driver.dispose();
        void refresh();
      }
    },
    [refresh],
  );

  const start = useCallback((kept: readonly MaskedFrame[], preset: TrainPreset) => run(newId(), preset, kept), [run]);
  const resume = useCallback((b: SavedBuild) => run(b.id, b.preset), [run]);
  /** Shows a finished build again, from its checkpoints. */
  const open = useCallback(
    async (b: SavedBuild) => {
      try {
        const cp = blobCheckpointStore(blobs());
        const ply = await cp.get(b.id, "train");
        const solve = await cp.get(b.id, "solve");
        if (!ply || !solve) return setState({ status: "failed", jobId: b.id, code: "ai_failed" });
        const { registered, total, coverage } = readSolveSummary(solve);
        setState({ status: "done", jobId: b.id, result: { ply, frames: total, registered, splats: readSplatPly(ply).count, seconds: {}, ...(coverage ? { coverage } : {}) } });
      } catch {
        setState({ status: "failed", jobId: b.id, code: "ai_failed" });
      }
    },
    [],
  );
  const discard = useCallback(
    async (id: string) => {
      await removeJobFiles(blobs(), id).catch(() => undefined);
      setState((s) => (s.status !== "running" && "jobId" in s && s.jobId === id ? { status: "idle" } : s));
      await refresh();
    },
    [refresh],
  );
  const cancel = useCallback(() => {
    abort.current?.abort();
    setState({ status: "idle" });
    void refresh();
  }, [refresh]);
  return { state, saved, start, resume, open, discard, cancel };
}
