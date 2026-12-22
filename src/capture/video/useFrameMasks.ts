import { useCallback, useEffect, useRef, useState } from "react";
import { runMasks, type MasksProgress, type MasksWorkerLike } from "./masksClient";
import { selectByMask, type MaskSelection } from "./maskSelect";
import type { ExtractedFrame } from "./extract";

export interface MaskedFrame {
  frame: ExtractedFrame;
  mask: Blob;
}
export type MasksState =
  | { status: "idle" }
  | { status: "running"; progress: MasksProgress }
  | { status: "done"; kept: MaskedFrame[]; selection: MaskSelection; ms: number }
  | { status: "failed"; code: string };

const defaultWorker = (): MasksWorkerLike => new Worker(new URL("./masks.worker.ts", import.meta.url), { type: "module" }) as unknown as MasksWorkerLike;

/** Cuts the object out of every frame of one video (a mask next to each frame), then keeps the frames whose mask is usable. Leaving the page or starting again stops the old run. */
export function useFrameMasks() {
  const [state, setState] = useState<MasksState>({ status: "idle" });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const start = useCallback(async (frames: readonly ExtractedFrame[]) => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setState({ status: "running", progress: { stage: "download", fraction: 0 } });
    const r = await runMasks(defaultWorker, frames.map((f) => f.jpeg), { signal: ac.signal, onProgress: (progress) => !ac.signal.aborted && setState({ status: "running", progress }) });
    if (ac.signal.aborted) return;
    if (!r.ok) return setState({ status: "failed", code: r.code });
    const selection = selectByMask(r.results.map((x) => x.stats));
    setState({ status: "done", selection, ms: r.ms, kept: selection.keep.map((i) => ({ frame: frames[i]!, mask: r.results[i]!.mask! })) });
  }, []);
  const cancel = useCallback(() => {
    abort.current?.abort();
    setState({ status: "idle" });
  }, []);
  return { state, start, cancel };
}
