import { useCallback, useEffect, useRef, useState } from "react";
import type { Fast3dStats } from "./fast3d";
import { runFast3d, type Fast3dWorkerLike } from "./fast3dClient";
import type { GpuTraceSummary } from "./gpuTrace";
import type { ProgressStage } from "./protocol";

export type Fast3dState =
  | { status: "idle" }
  | { status: "running"; stage: ProgressStage; fraction: number; cached?: boolean }
  | { status: "done"; stats: Fast3dStats; glb: Uint8Array; previewUrl: string; seconds: number; gpu?: GpuTraceSummary }
  | { status: "failed"; code: string };

/** Diagnostics switch: `localStorage["oc:gpu-trace"] = "1"` times every GPU submit (a promise each, so off by default). */
const traceWanted = () => {
  try {
    return localStorage.getItem("oc:gpu-trace") === "1";
  } catch {
    return false;
  }
};

const defaultWorker = (): Fast3dWorkerLike => new Worker(new URL("./fast3d.worker.ts", import.meta.url), { type: "module" }) as unknown as Fast3dWorkerLike;

/** One Fast 3D run at a time, from a photo to a .glb. Cancelling or leaving the page ends the worker and with it the GPU memory. */
export function useFast3d(createWorker: () => Fast3dWorkerLike = defaultWorker) {
  const [state, setState] = useState<Fast3dState>({ status: "idle" });
  const abort = useRef<AbortController | null>(null);
  const url = useRef<string | null>(null);

  const dropUrl = () => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  };
  useEffect(
    () => () => {
      abort.current?.abort();
      dropUrl();
    },
    [],
  );

  const start = useCallback(
    async (file: Blob, gridSize: number) => {
      abort.current?.abort();
      dropUrl();
      const ac = new AbortController();
      abort.current = ac;
      setState({ status: "running", stage: "waiting", fraction: 0 });
      const t0 = performance.now();
      const r = await runFast3d(createWorker, file, {
        gridSize,
        trace: traceWanted(),
        signal: ac.signal,
        onProgress: (p) => setState((cur) => (cur.status === "running" ? { status: "running", stage: p.stage, fraction: p.fraction, cached: p.cached } : cur)),
      });
      if (ac.signal.aborted) return; // cancelled, or replaced by a newer run that owns the state now
      if (!r.ok) return setState({ status: "failed", code: r.code });
      url.current = URL.createObjectURL(r.preview);
      setState({ status: "done", stats: r.stats, glb: r.glb, previewUrl: url.current, seconds: (performance.now() - t0) / 1000, gpu: r.gpu });
    },
    [createWorker],
  );
  const cancel = useCallback(() => {
    abort.current?.abort();
    setState({ status: "idle" });
  }, []);
  const reset = useCallback(() => {
    dropUrl();
    setState({ status: "idle" });
  }, []);
  return { state, start, cancel, reset };
}
