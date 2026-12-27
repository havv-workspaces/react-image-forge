import { useCallback, useEffect, useReducer, useRef } from "react";
import { prefetchModel, removeBackgroundOf, upscaleOf } from "./api";
import { purgeIncompleteModels, requestPersistence } from "@workspaces/shared/ml";
import { aiJobsReducer, isFetching, revokeResults, type AiJob, type AiKind } from "./jobsState";
import type { BackgroundChoice } from "./models";
import { runAiJob, type RunApi } from "./runJob";

const api: RunApi = {
  imageSize: (file) =>
    createImageBitmap(file).then(
      (b) => {
        const s = { w: b.width, h: b.height };
        b.close();
        return s;
      },
      () => null,
    ),
  prefetch: prefetchModel as RunApi["prefetch"],
  removeBackground: removeBackgroundOf,
  upscale: upscaleOf,
  persist: () => void requestPersistence(typeof navigator === "undefined" ? undefined : navigator.storage),
  createUrl: (blob) => URL.createObjectURL(blob),
};

/**
 * The workbench's jobs and the thing that runs them: one at a time (a model is heavy; a cancelled job keeps the
 * slot until its work has really stopped), each with its own AbortController, results kept as preview URLs that
 * are revoked when a job is removed or the page unmounts.
 */
export function useAiJobs() {
  const [jobs, dispatch] = useReducer(aiJobsReducer, [] as AiJob[]);
  const [tick, wake] = useReducer((n: number) => n + 1, 0);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const controllers = useRef(new Map<string, AbortController>());
  const active = useRef<string | null>(null);

  // start the next queued job once the previous one has really finished
  useEffect(() => {
    if (active.current !== null) return;
    const next = jobs.find((j) => j.status === "queued");
    if (!next) return;
    active.current = next.id;
    const ctl = new AbortController();
    controllers.current.set(next.id, ctl);
    dispatch({ type: "start", id: next.id });
    void runAiJob({ ...next, status: "download" }, { signal: ctl.signal, dispatch, api }).finally(() => {
      controllers.current.delete(next.id);
      active.current = null;
      wake(); // look for the next job
    });
  }, [jobs, tick]);

  // aborting ends the worker mid-download; the page then removes what the worker could not
  const purge = () => void purgeIncompleteModels(typeof caches === "undefined" ? undefined : caches);

  /** Aborts a job that is running; true when it was downloading (only then is half a download left to purge). */
  const abortRunning = (id: string): boolean => {
    const ctl = controllers.current.get(id);
    ctl?.abort();
    return ctl !== undefined && isFetching(jobsRef.current.find((j) => j.id === id));
  };

  const cancel = useCallback((id: string) => {
    if (abortRunning(id)) purge();
    dispatch({ type: "cancel", id });
  }, []);

  const remove = useCallback((id: string) => {
    if (abortRunning(id)) purge();
    revokeResults(jobsRef.current.filter((j) => j.id === id));
    dispatch({ type: "remove", id });
  }, []);

  /** Clears the given jobs, or all of them without `ids`. */
  const clear = useCallback((ids?: readonly string[]) => {
    const doomed = jobsRef.current.filter((j) => !ids || ids.includes(j.id));
    let aborted = false;
    for (const j of doomed) aborted = abortRunning(j.id) || aborted;
    if (aborted) purge();
    revokeResults(doomed);
    dispatch({ type: "clear", ids });
  }, []);

  const add = useCallback((files: File[], kind: AiKind, choice?: BackgroundChoice) => dispatch({ type: "add", files, kind, choice }), []);

  // leaving the page ends running jobs and frees every preview
  useEffect(
    () => () => {
      for (const c of controllers.current.values()) c.abort();
      revokeResults(jobsRef.current);
    },
    [],
  );

  return { jobs, add, cancel, remove, clear };
}
