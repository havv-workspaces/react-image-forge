// The AI workbench's jobs: pure state (no worker, no blobs created here), so every transition is tested alone.
import type { BackgroundChoice } from "./models";

export type AiKind = "removeBg" | "stickerCut" | "upscale2" | "upscale4";
export type AiStatus = "queued" | "download" | "run" | "done" | "error" | "cancelled";

export interface AiResultFile {
  blob: Blob;
  /** An object URL for the preview; revoked when the job goes away. */
  url: string;
  name: string;
  bytes: number;
  width: number;
  height: number;
}

export interface AiJob {
  id: string;
  file: File;
  kind: AiKind;
  /** Which background model, for `removeBg` and `stickerCut` (chosen when the job was added). */
  choice?: BackgroundChoice;
  status: AiStatus;
  /** 0..1 while running. */
  progress: number;
  downloaded?: { loaded: number; total: number; cached: boolean };
  mode?: "gpu" | "cpu";
  result?: AiResultFile;
  code?: string;
}

export type AiAction =
  | { type: "add"; files: File[]; kind: AiKind; choice?: BackgroundChoice }
  | { type: "start"; id: string }
  | { type: "downloading"; id: string; loaded: number; total: number; cached: boolean }
  | { type: "running"; id: string; mode: "gpu" | "cpu" }
  | { type: "progress"; id: string; fraction: number }
  | { type: "finish"; id: string; result: AiResultFile }
  | { type: "fail"; id: string; code: string }
  | { type: "cancel"; id: string }
  | { type: "remove"; id: string }
  | { type: "clear"; ids?: readonly string[] };

let counter = 0;
const newId = (): string => `a${++counter}`;
const isLive = (j: AiJob) => j.status === "queued" || j.status === "download" || j.status === "run";

const patch = (jobs: AiJob[], id: string, when: (j: AiJob) => boolean, change: (j: AiJob) => AiJob): AiJob[] => {
  const j = jobs.find((x) => x.id === id);
  if (!j || !when(j)) return jobs; // nothing to change: the same array comes back, so React does not re-render
  return jobs.map((x) => (x === j ? change(x) : x));
};

export function aiJobsReducer(jobs: AiJob[], action: AiAction): AiJob[] {
  switch (action.type) {
    case "add":
      return [...jobs, ...action.files.map((file): AiJob => ({ id: newId(), file, kind: action.kind, ...(action.choice ? { choice: action.choice } : {}), status: "queued", progress: 0 }))];
    case "start":
      return patch(jobs, action.id, (j) => j.status === "queued", (j) => ({ ...j, status: "download" }));
    case "downloading":
      return patch(jobs, action.id, (j) => j.status === "download", (j) => ({ ...j, downloaded: { loaded: action.loaded, total: action.total, cached: action.cached } }));
    case "running":
      return patch(jobs, action.id, (j) => j.status === "download" || j.status === "run", (j) => ({ ...j, status: "run", mode: action.mode }));
    case "progress":
      return patch(jobs, action.id, (j) => j.status === "run" && action.fraction > j.progress, (j) => ({ ...j, progress: Math.min(1, action.fraction) }));
    case "finish":
      return patch(jobs, action.id, isLive, (j) => ({ ...j, status: "done", progress: 1, result: action.result }));
    case "fail":
      return patch(jobs, action.id, isLive, (j) => ({ ...j, status: "error", code: action.code }));
    case "cancel":
      return patch(jobs, action.id, isLive, (j) => ({ ...j, status: "cancelled" }));
    case "remove":
      return jobs.filter((j) => j.id !== action.id);
    case "clear":
      return action.ids ? jobs.filter((j) => !action.ids!.includes(j.id)) : [];
  }
}

/** Frees the preview URLs of these jobs: call it before the jobs are dropped. */
export function revokeResults(jobs: readonly AiJob[]): void {
  for (const j of jobs) if (j.result) URL.revokeObjectURL(j.result.url);
}

/** Whether this job is downloading a model right now. A job waiting in the queue is not, so stopping it leaves no half download. */
export const isFetching = (job: AiJob | undefined): boolean => job?.status === "download" && job.downloaded?.cached === false;
