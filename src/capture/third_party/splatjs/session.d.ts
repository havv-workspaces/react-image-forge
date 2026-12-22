// Types for the part of splat.js the app uses (the library is plain JavaScript; see VENDORED.md). Added by us, not part of the pinned commit. The app imports session.js, never index.js: that one re-exports io/video.js, which needs mediabunny (left out, MPL-2.0).
export interface SplatCamera {
  readonly [key: string]: unknown;
}
export interface SplatRecon {
  cams: SplatCamera[];
  points: unknown[];
}
export interface SplatSessionOptions {
  maxIters?: number;
}
export type SplatInput = Blob | { source: Blob; name?: string; mask?: Blob };
export interface SplatSession {
  frames: unknown[];
  opts: SplatSessionOptions;
  recon: SplatRecon | null;
  trainer: { iter: number; n: number } | null;
  on(type: "stage", fn: (e: { stage: string; done: number; total: number }) => void): unknown;
  on(type: "metrics", fn: (e: { iter: number; splats?: number }) => void): unknown;
  on(type: "event", fn: (e: { kind: string; iter?: number; splats?: number }) => void): unknown;
  on(type: "log", fn: (m: unknown) => void): unknown;
  load(files: SplatInput[]): Promise<unknown[]>;
  solve(): Promise<SplatRecon>;
  useReconstruction(recon: SplatRecon): SplatRecon;
  seed(): Promise<unknown>;
  start(): void;
  finish(): Promise<void>;
  exportPlyBlob(): Promise<Blob>;
  dispose(): void;
}
export function createSession(opts?: SplatSessionOptions): SplatSession;
export function undistortFrames(frames: unknown[], recon: SplatRecon): boolean;
