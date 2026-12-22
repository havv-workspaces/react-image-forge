// The high-quality build as an engine job (ADR-0021): three steps, each saved before the next starts, so a reload, a
// crash or a lost GPU continues from the last one instead of the start.
//   frames : the whole frames and their masks, packed. Saved first, so a resume needs neither the video nor the page.
//   solve  : where the camera was in every frame (SfM, about 40 s of 73), plus how many frames found one.
//   train  : the trained splat (.ply). Training is one step: an interruption in it costs the training, not the solve.
// The GPU session lives behind `HqDriver` (a worker in the page); this file only decides what runs, in what order, and
// what is read back from the checkpoints.
import type { OrbitCoverage } from "../splat/orbitCoverage";
import { judgePoses } from "../splat/trainPlan";
import type { TrainPreset } from "../splat/trainPlan";
import { packValue, unpackValue } from "../splat/pack";
import type { TrainFrame } from "../splat/trainProtocol";
import type { JobSpec } from "./engine";

export const HQ_KIND = "hq_splat";

export interface HqDriver {
  /** Decode the frames in a fresh session (the camera solve and the training both need them). */
  load(frames: TrainFrame[], onProgress: (fraction: number) => void): Promise<void>;
  /** Find the camera of every loaded frame. `recon` is the solve, packed (see splat/pack.ts), to be handed back to `useRecon` later. */
  solve(onProgress: (fraction: number) => void): Promise<{ recon: Uint8Array; registered: number; total: number; coverage: OrbitCoverage }>;
  /** Continue from a saved solve instead of solving again (the frames must be loaded). */
  useRecon(recon: Uint8Array): Promise<void>;
  /** Seed and train; the result is the splat as .ply bytes. */
  train(preset: TrainPreset, onProgress: (fraction: number) => void): Promise<Uint8Array>;
  /** Throw the session away and start a fresh one (after a lost GPU). */
  restart(): Promise<void>;
}

const coded = (code: string) => Object.assign(new Error(code), { code });

interface PackedFrame {
  name: string;
  jpeg: Uint8Array;
  mask: Uint8Array;
}
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

export async function packFrames(frames: readonly TrainFrame[]): Promise<Uint8Array> {
  const list: PackedFrame[] = [];
  for (const f of frames) list.push({ name: f.name, jpeg: await bytesOf(f.jpeg), mask: await bytesOf(f.mask) });
  return packValue({ frames: list });
}

export async function unpackFrames(bytes: Uint8Array): Promise<TrainFrame[]> {
  const v = unpackValue(bytes) as { frames?: unknown };
  if (!v || typeof v !== "object" || !Array.isArray(v.frames)) throw new Error("pack_corrupt");
  return v.frames.map((f: unknown) => {
    const p = f as Partial<PackedFrame>;
    if (!p || typeof p.name !== "string" || !(p.jpeg instanceof Uint8Array) || !(p.mask instanceof Uint8Array)) throw new Error("pack_corrupt");
    return { name: p.name, jpeg: new Blob([p.jpeg as BlobPart], { type: "image/jpeg" }), mask: new Blob([p.mask as BlobPart], { type: "image/png" }) };
  });
}

/** How many frames found their camera and how much of a circle they went around, read back from the solve checkpoint (`coverage` is missing in builds saved before it was measured). */
export function readSolveSummary(bytes: Uint8Array): { registered: number; total: number; coverage?: OrbitCoverage } {
  const v = unpackValue(bytes) as { registered?: unknown; total?: unknown; coverage?: unknown };
  if (!v || !Number.isInteger(v.registered) || !Number.isInteger(v.total)) throw new Error("pack_corrupt");
  const c = v.coverage as Partial<OrbitCoverage> | undefined;
  const coverage = c && typeof c.arcDeg === "number" && typeof c.elevationSpreadDeg === "number" && (c.verdict === "full" || c.verdict === "partial" || c.verdict === "narrow") ? (c as OrbitCoverage) : undefined;
  return { registered: v.registered as number, total: v.total as number, ...(coverage ? { coverage } : {}) };
}
function readSolveRecon(bytes: Uint8Array): Uint8Array {
  const v = unpackValue(bytes) as { recon?: unknown };
  if (!v || !(v.recon instanceof Uint8Array)) throw new Error("pack_corrupt");
  return v.recon;
}

export interface HqJobOptions {
  id: string;
  preset: TrainPreset;
  /** Only for a new job. A resumed job reads its frames from the checkpoint. */
  frames?: readonly TrainFrame[];
  driver: HqDriver;
}

export function hqJob({ id, preset, frames, driver }: HqJobOptions): JobSpec {
  // what the driver's session holds right now; a restart empties it
  let loaded = false;
  let hasRecon = false;
  const ensureLoaded = async (packed: Uint8Array, attempt: number, onProgress: (f: number) => void) => {
    if (attempt > 1) {
      await driver.restart();
      loaded = false;
      hasRecon = false;
    }
    if (loaded) return;
    await driver.load(await unpackFrames(packed), onProgress);
    loaded = true;
  };
  return {
    id,
    kind: HQ_KIND,
    key: `${HQ_KIND}:${preset}`,
    steps: [
      {
        id: "frames",
        deps: [],
        async run({ progress }) {
          if (!frames) throw coded("frames_missing");
          const packed = await packFrames(frames);
          progress(1);
          return packed;
        },
      },
      {
        id: "solve",
        deps: ["frames"],
        async run({ inputs, attempt, progress }) {
          await ensureLoaded(inputs.frames!, attempt, (f) => progress(f * 0.2));
          const r = await driver.solve((f) => progress(0.2 + f * 0.8));
          if (judgePoses(r.registered, r.total) === "no_poses") throw coded("no_poses");
          hasRecon = true;
          return packValue({ registered: r.registered, total: r.total, coverage: r.coverage, recon: r.recon });
        },
      },
      {
        id: "train",
        deps: ["frames", "solve"],
        async run({ inputs, attempt, progress }) {
          await ensureLoaded(inputs.frames!, attempt, (f) => progress(f * 0.1));
          if (!hasRecon) {
            await driver.useRecon(readSolveRecon(inputs.solve!));
            hasRecon = true;
          }
          return driver.train(preset, (f) => progress(0.1 + f * 0.9));
        },
      },
    ],
  };
}
