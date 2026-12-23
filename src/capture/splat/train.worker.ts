/// <reference lib="webworker" />
// The GPU session of the high-quality build (D17), one request at a time from the page (see hqDriver.ts): splat.js decodes
// the whole frames with their masks, finds the camera of every frame (SfM) and trains the splat. Training is an
// optimisation for ONE scene (the Gaussians are the result), not a model that is loaded or fine-tuned. The first request
// (`open`) waits for the shared `gpu-heavy` lock and keeps it until the page ends this worker, which also cancels the job.
// Only fixed codes leave here.
import { allowOwnOriginWorkerUrls } from "../../forge/avif-threads";
import { withGpuLock } from "@workspaces/shared/ml";
import { createSession, undistortFrames, type SplatRecon, type SplatSession } from "../third_party/splatjs/session.js";
import { orbitCoverage, type PoseLike } from "./orbitCoverage";
import { packValue, unpackValue } from "./pack";
import type { HqRequest, HqResponse, HqValue } from "./trainProtocol";

const KNOWN = new Set(["aborted", "no_webgpu", "too_few_frames", "gpu_lost", "pack_unsupported", "pack_corrupt", "ai_failed"]);
const codeOf = (e: unknown): string => (e instanceof Error && KNOWN.has(e.message) ? e.message : "ai_failed");
const post = (m: HqResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

let session: SplatSession | null = null;
let releaseGpu: (() => void) | null = null;
let opened = false;

const need = (): SplatSession => {
  if (!session) throw new Error("ai_failed");
  return session;
};
/** A bar that only moves forward, whatever the stages report (the camera solve has stages of its own). */
const forward = (send: (f: number) => void) => {
  let top = 0;
  return (f: number) => {
    if (Number.isFinite(f) && f > top) {
      top = Math.min(1, f);
      send(top);
    }
  };
};

async function handle(req: HqRequest): Promise<HqValue> {
  const say = (stage: string, fraction: number, extra: { iter?: number; splats?: number } = {}) => post({ id: req.id, type: "progress", stage, fraction, ...extra });
  switch (req.op) {
    case "open":
      throw new Error("ai_failed"); // handled by the caller: it never reaches here
    case "load": {
      if (!opened) throw new Error("ai_failed");
      if (req.frames.length < 8) throw new Error("too_few_frames");
      if (!("gpu" in navigator)) throw new Error("no_webgpu");
      allowOwnOriginWorkerUrls(self as unknown as Parameters<typeof allowOwnOriginWorkerUrls>[0], self.location.origin);
      session?.dispose();
      const s = createSession({});
      session = s;
      const bar = forward((f) => say("decode", f));
      s.on("stage", (e) => e.stage === "decode" && e.total > 0 && bar(e.done / e.total));
      // The whole frame goes to the camera solve; its mask only to training (the cut-out frame would find far fewer cameras).
      await s.load(req.frames.map((f) => ({ source: new File([f.jpeg], f.name, { type: "image/jpeg" }), name: f.name, mask: f.mask })));
      return { op: "load" };
    }
    case "solve": {
      const s = need();
      const bar = forward((f) => say("solve", f));
      s.on("stage", (e) => e.stage !== "decode" && e.stage !== "seed" && e.stage !== "train" && e.total > 0 && bar(e.stage === "solved" ? 1 : Math.min(0.95, e.done / e.total)));
      const recon = await s.solve();
      return { op: "solve", recon: packValue(recon), registered: recon.cams.length, total: s.frames.length, coverage: orbitCoverage(recon.cams as unknown as PoseLike[]) };
    }
    case "useRecon": {
      const s = need();
      const recon = unpackValue(req.recon) as SplatRecon;
      if (!recon || !Array.isArray(recon.cams)) throw new Error("pack_corrupt");
      s.useReconstruction(recon);
      undistortFrames(s.frames, s.recon!); // the frames are undistorted by the solve; a resumed session must do the same
      return { op: "useRecon" };
    }
    case "train": {
      const s = need();
      s.opts.maxIters = req.maxIters;
      let complete: (() => void) | null = null;
      let lost = false;
      const trained = new Promise<void>((resolve) => (complete = resolve));
      let lastPost = 0;
      s.on("metrics", (e) => {
        const now = performance.now();
        if (now - lastPost < 250) return; // the trainer reports often; the page needs a few updates a second
        lastPost = now;
        say("train", e.iter / req.maxIters, { iter: e.iter, ...(e.splats !== undefined ? { splats: e.splats } : {}) });
      });
      s.on("event", (e) => {
        if (e.kind === "train-complete") complete?.();
        else if (e.kind === "device-lost") {
          lost = true;
          complete?.();
        }
      });
      await s.seed();
      s.start();
      await trained;
      if (lost) throw new Error("gpu_lost");
      const ply = new Uint8Array(await (await s.exportPlyBlob()).arrayBuffer());
      const summary = { splats: s.trainer?.n ?? 0, iterations: s.trainer?.iter ?? 0 };
      return { op: "train", ply, summary };
    }
  }
}

self.onmessage = (e: MessageEvent<HqRequest>) => {
  const req = e.data;
  if (req.op === "open") {
    // One heavy GPU job at a time on this origin (ADR-0015, shared with the converter's AI jobs): wait for the lock, hold it
    // until this worker is ended. The page treats silence as a hang, so say "still waiting" meanwhile.
    withGpuLock({ locks: navigator.locks, gpu: true, onWaiting: () => post({ id: req.id, type: "progress", stage: "waiting", fraction: 0 }) }, () => {
      opened = true;
      post({ id: req.id, type: "done", value: { op: "open" } });
      return new Promise<void>((resolve) => (releaseGpu = resolve));
    }).catch((err: unknown) => post({ id: req.id, type: "error", code: codeOf(err) }));
    return;
  }
  handle(req).then(
    (value) => post({ id: req.id, type: "done", value }, value.op === "train" ? [value.ply.buffer as ArrayBuffer] : []),
    (err: unknown) => post({ id: req.id, type: "error", code: codeOf(err) }),
  );
};

self.addEventListener("beforeunload", () => releaseGpu?.());
