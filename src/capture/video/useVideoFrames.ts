import { useCallback, useEffect, useRef, useState } from "react";
import { extractFrames, type ExtractResult } from "./extract";

export type VideoState =
  | { status: "idle" }
  | { status: "running"; done: number; total: number }
  | { status: "done"; name: string; result: ExtractResult; previews: string[] }
  | { status: "failed"; code: string };

const KNOWN = new Set(["video_unsupported", "video_too_large", "video_too_short", "video_too_long", "video_unreadable"]);
const PREVIEWS = 12;

/** One video at a time, turned into its best frames in this tab. Leaving the page or choosing again stops the old run. */
export function useVideoFrames() {
  const [state, setState] = useState<VideoState>({ status: "idle" });
  const abort = useRef<AbortController | null>(null);
  const urls = useRef<string[]>([]);
  const dropUrls = () => {
    for (const u of urls.current) URL.revokeObjectURL(u);
    urls.current = [];
  };
  useEffect(
    () => () => {
      abort.current?.abort();
      dropUrls();
    },
    [],
  );

  const start = useCallback(async (file: File) => {
    abort.current?.abort();
    dropUrls();
    const ac = new AbortController();
    abort.current = ac;
    setState({ status: "running", done: 0, total: 1 });
    try {
      const result = await extractFrames(file, { signal: ac.signal, onProgress: (done, total) => !ac.signal.aborted && setState({ status: "running", done, total }) });
      if (ac.signal.aborted) return;
      const step = Math.max(1, Math.ceil(result.frames.length / PREVIEWS));
      urls.current = result.frames.filter((_, i) => i % step === 0).map((f) => URL.createObjectURL(f.jpeg));
      setState({ status: "done", name: file.name, result, previews: urls.current });
    } catch (e) {
      if (ac.signal.aborted) return;
      setState({ status: "failed", code: e instanceof Error && KNOWN.has(e.message) ? e.message : "failed" });
    }
  }, []);
  const cancel = useCallback(() => {
    abort.current?.abort();
    dropUrls();
    setState({ status: "idle" });
  }, []);
  return { state, start, cancel };
}
