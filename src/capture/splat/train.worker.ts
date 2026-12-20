/// <reference lib="webworker" />
// The high-quality build (D17) off the main thread: splat.js finds the camera of every whole frame (SfM), then trains the
// splat on the masked frames. Training is an optimisation for ONE scene (hundreds of thousands of Gaussians are the result),
// not a model that is loaded or fine-tuned. One run per worker, under the shared `gpu-heavy` lock; the page ends the worker
// afterwards (and to cancel), which frees the GPU. Only fixed codes leave here.
import { allowOwnOriginWorkerUrls } from "../../forge/avif-threads";
import { withGpuLock } from "../../lib/gpuLock";
import { createSession, type SplatSession } from "../third_party/splatjs/session.js";
import { judgePoses, overallTrainProgress, TRAIN_PRESETS } from "./trainPlan";
import type { TrainRequest, TrainResponse } from "./trainProtocol";

const KNOWN = new Set(["aborted", "no_webgpu", "no_poses", "too_few_frames", "gpu_lost", "ai_failed"]);
const codeOf = (e: unknown): string => (e instanceof Error && KNOWN.has(e.message) ? e.message : "ai_failed");
const post = (m: TrainResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
const sec = (from: number) => Math.round(((performance.now() - from) / 1000) * 10) / 10;

async function run(req: TrainRequest): Promise<void> {
  if (req.frames.length < 8) throw new Error("too_few_frames");
  if (!("gpu" in navigator)) throw new Error("no_webgpu");
  allowOwnOriginWorkerUrls(self as unknown as Parameters<typeof allowOwnOriginWorkerUrls>[0], self.location.origin);
  const { maxIters } = TRAIN_PRESETS[req.preset];
  const session: SplatSession = createSession({ maxIters });
  try {
    let lastPost = 0;
    const say = (stage: string, fraction: number, extra: { iter?: number; splats?: number } = {}, force = false) => {
      const now = performance.now();
      if (!force && now - lastPost < 250) return; // the trainer reports often; the page needs a few updates a second
      lastPost = now;
      post({ id: req.id, type: "progress", stage, fraction, ...extra });
    };
    session.on("stage", (e) => say(e.stage, overallTrainProgress(e), {}, e.done === 0 || e.done === e.total));
    session.on("metrics", (e) => say("train", overallTrainProgress({ stage: "train", done: e.iter, total: maxIters }), { iter: e.iter, ...(e.splats !== undefined ? { splats: e.splats } : {}) }));
    let complete: (() => void) | null = null;
    let lost = false;
    const trained = new Promise<void>((resolve) => (complete = resolve));
    session.on("event", (e) => {
      if (e.kind === "train-complete") complete?.();
      else if (e.kind === "device-lost") {
        lost = true;
        complete?.();
      }
    });

    // The whole frame goes to the camera solve; its mask only to training (the cut-out frame would find far fewer cameras).
    const files = req.frames.map((f) => ({ source: new File([f.jpeg], f.name, { type: "image/jpeg" }), name: f.name, mask: f.mask }));
    const seconds = { decode: 0, solve: 0, seed: 0, train: 0, export: 0 };
    let t = performance.now();
    await session.load(files);
    seconds.decode = sec(t);

    t = performance.now();
    const recon = await session.solve();
    seconds.solve = sec(t);
    const verdict = judgePoses(recon.cams.length, session.frames.length);
    if (verdict === "no_poses") throw new Error("no_poses");

    t = performance.now();
    await session.seed();
    seconds.seed = sec(t);

    t = performance.now();
    session.start();
    await trained;
    if (lost) throw new Error("gpu_lost");
    seconds.train = sec(t);

    t = performance.now();
    const blob = await session.exportPlyBlob();
    const ply = new Uint8Array(await blob.arrayBuffer());
    seconds.export = sec(t);
    post(
      { id: req.id, type: "done", ply, stats: { frames: session.frames.length, registered: recon.cams.length, splats: session.trainer?.n ?? 0, iterations: session.trainer?.iter ?? 0, poses: verdict, seconds } },
      [ply.buffer as ArrayBuffer],
    );
  } finally {
    session.dispose();
  }
}

self.onmessage = (e: MessageEvent<TrainRequest>) => {
  const req = e.data;
  withGpuLock({ locks: navigator.locks, gpu: true, onWaiting: () => post({ id: req.id, type: "progress", stage: "waiting", fraction: 0 }) }, () => run(req)).catch((err: unknown) => {
    post({ id: req.id, type: "error", code: codeOf(err) });
  });
};
