import type { OrbitCoverage } from "./orbitCoverage";

export interface TrainFrame {
  name: string;
  /** The whole frame (JPEG): the camera solve needs the background too. */
  jpeg: Blob;
  /** The cut-out mask (PNG), used for training only. */
  mask: Blob;
}

/** One request at a time to the GPU session in the worker. `open` waits for the shared GPU lock and holds it until the worker is ended. */
export type HqRequest =
  | { id: number; op: "open" }
  | { id: number; op: "load"; frames: TrainFrame[] }
  | { id: number; op: "solve" }
  | { id: number; op: "useRecon"; recon: Uint8Array }
  | { id: number; op: "train"; maxIters: number };

export interface TrainSummary {
  splats: number;
  iterations: number;
}
/** What a finished request hands back. */
export type HqValue = { op: "open" } | { op: "load" } | { op: "solve"; recon: Uint8Array; registered: number; total: number; coverage: OrbitCoverage } | { op: "useRecon" } | { op: "train"; ply: Uint8Array; summary: TrainSummary };

/** `waiting`: another job holds the GPU. `fraction` is how far the current request is. */
export type HqResponse =
  | { id: number; type: "progress"; stage: string; fraction: number; iter?: number; splats?: number }
  | { id: number; type: "done"; value: HqValue }
  | { id: number; type: "error"; code: string };
