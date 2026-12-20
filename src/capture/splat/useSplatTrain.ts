import { useCallback, useEffect, useRef, useState } from "react";
import type { MaskedFrame } from "../video/useFrameMasks";
import { runTrain, type TrainProgress, type TrainWorkerLike } from "./trainClient";
import type { TrainPreset } from "./trainPlan";
import type { TrainStats } from "./trainProtocol";

export type TrainState =
  | { status: "idle" }
  | { status: "running"; progress: TrainProgress }
  | { status: "done"; ply: Uint8Array; stats: TrainStats }
  | { status: "failed"; code: string };

const defaultWorker = (): TrainWorkerLike => new Worker(new URL("./train.worker.ts", import.meta.url), { type: "module" }) as unknown as TrainWorkerLike;

/** One high-quality build at a time, from the masked frames of a video. Leaving the page or starting again stops the old run. */
export function useSplatTrain() {
  const [state, setState] = useState<TrainState>({ status: "idle" });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const start = useCallback(async (kept: readonly MaskedFrame[], preset: TrainPreset) => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setState({ status: "running", progress: { stage: "decode", fraction: 0 } });
    const frames = kept.map((k) => ({ name: `frame-${String(k.frame.index + 1).padStart(3, "0")}.jpg`, jpeg: k.frame.jpeg, mask: k.mask }));
    const r = await runTrain(defaultWorker, frames, preset, { signal: ac.signal, onProgress: (progress) => !ac.signal.aborted && setState({ status: "running", progress }) });
    if (ac.signal.aborted) return;
    setState(r.ok ? { status: "done", ply: r.ply, stats: r.stats } : { status: "failed", code: r.code });
  }, []);
  const cancel = useCallback(() => {
    abort.current?.abort();
    setState({ status: "idle" });
  }, []);
  return { state, start, cancel };
}
