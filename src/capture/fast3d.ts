// "Make 3D" from one photo, as a sequence of steps whose browser parts (decoding, the models, the GPU) are
// injected, so the order, the error handling and the mesh work are tested without a browser or a GPU.
//
//   photo -> cut-out (IS-Net) -> 512 x 512 on grey -> triplane (TripoSR) -> density + colour grid -> surface
//         -> drop specks -> upright, on the ground, unit size -> .glb
import { writeGlb } from "./glb";
import { countParts, groundAndScale, removeSmallParts, toViewerFrame, type Mesh } from "./mesh";
import { prepareSubject, type Bbox } from "./subject";
import { extractSurface } from "./surfaceNets";

export type Stage = "decode" | "cutout" | "triplane" | "grid" | "mesh";

/** From TripoSR's config: the grid spans -0.87 to 0.87 on each axis, and the surface is where density passes 25. */
export const GRID_RADIUS = 0.87;
export const DENSITY_THRESHOLD = 25;
export const DEFAULT_GRID = 192;
/** Parts with fewer than this fraction of the faces of the main body are specks and are dropped. */
const SPECK_FRACTION = 0.05;

export interface Photo {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}
export interface Grid {
  /** n x n x n, index (x * n + y) * n + z. */
  density: Float32Array;
  /** Three bytes per grid point, sRGB. */
  color: Uint8Array;
}
export interface Fast3dDeps {
  decode(file: Blob): Promise<Photo>;
  /** The mask of the object: 0..255 per photo pixel. */
  cutout(photo: Photo): Promise<Uint8Array>;
  /** Frees the background model; the 3D model is only loaded after this (one heavy model at a time). */
  releaseBackground(): Promise<void>;
  triplane(tensor: Float32Array): Promise<Float32Array>;
  grid(triplane: Float32Array, n: number, onProgress?: (fraction: number) => void): Promise<Grid>;
  onStage?(stage: Stage, fraction: number): void;
  signal?: AbortSignal;
}
export interface Fast3dStats {
  vertices: number;
  faces: number;
  /** Separate pieces left after the specks are dropped: more than one usually means a second object was in the photo. */
  parts: number;
  gridSize: number;
  /** Width, height, depth of the finished model (its largest side is 1). */
  size: [number, number, number];
  subject: Bbox;
  timingsMs: Record<Stage, number>;
}
export interface Fast3dResult {
  glb: Uint8Array;
  /** What the 3D model was shown: the cut-out on grey, 512 x 512 RGBA. */
  preview: Uint8ClampedArray;
  stats: Fast3dStats;
}

const checkAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new Error("aborted");
};

/** The next batch size for the grid: halved after a batch over 100 ms (a long GPU submit risks a driver reset), never grown. */
export function nextBatchSize(current: number, lastBatchMs: number): number {
  return lastBatchMs > 100 ? Math.max(16384, Math.floor(current / 2)) : current;
}

export async function makeFast3d(file: Blob, deps: Fast3dDeps, opts: { gridSize?: number } = {}): Promise<Fast3dResult> {
  const n = opts.gridSize ?? DEFAULT_GRID;
  const timings = {} as Record<Stage, number>;
  const stage = async <T>(s: Stage, work: () => Promise<T> | T): Promise<T> => {
    checkAbort(deps.signal);
    deps.onStage?.(s, 0);
    const t0 = performance.now();
    const r = await work();
    timings[s] = Math.round(performance.now() - t0);
    deps.onStage?.(s, 1);
    return r;
  };

  const photo = await stage("decode", () => deps.decode(file));
  const alpha = await stage("cutout", () => deps.cutout(photo));
  const prepared = prepareSubject(photo.rgba, photo.width, photo.height, alpha); // throws no_subject before any 3D work
  await deps.releaseBackground();
  const triplane = await stage("triplane", () => deps.triplane(prepared.tensor));
  const grid = await stage("grid", () => deps.grid(triplane, n, (f) => deps.onStage?.("grid", f)));

  const mesh = await stage("mesh", () => {
    const surface = extractSurface(grid.density, n, DENSITY_THRESHOLD);
    if (surface.indices.length === 0) throw new Error("empty_mesh");
    const vertexCount = surface.positions.length / 3;
    const positions = new Float32Array(surface.positions.length);
    const colors = new Float32Array(surface.positions.length);
    for (let v = 0; v < vertexCount; v++) {
      const g = [surface.positions[v * 3]!, surface.positions[v * 3 + 1]!, surface.positions[v * 3 + 2]!];
      for (let a = 0; a < 3; a++) positions[v * 3 + a] = (g[a]! / (n - 1)) * 2 * GRID_RADIUS - GRID_RADIUS;
      const at = (Math.min(n - 1, Math.round(g[0]!)) * n + Math.min(n - 1, Math.round(g[1]!))) * n + Math.min(n - 1, Math.round(g[2]!));
      for (let c = 0; c < 3; c++) colors[v * 3 + c] = grid.color[at * 3 + c]! / 255;
    }
    const cleaned = removeSmallParts({ positions, indices: surface.indices, colors }, SPECK_FRACTION);
    if (cleaned.indices.length === 0) throw new Error("empty_mesh");
    return groundAndScale(toViewerFrame(cleaned)).mesh as Mesh;
  });
  checkAbort(deps.signal);

  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < mesh.positions.length; v += 3)
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, mesh.positions[v + a]!);
      hi[a] = Math.max(hi[a]!, mesh.positions[v + a]!);
    }
  return {
    glb: writeGlb(mesh),
    preview: prepared.rgba,
    stats: {
      vertices: mesh.positions.length / 3,
      faces: mesh.indices.length / 3,
      parts: countParts(mesh),
      gridSize: n,
      size: [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!],
      subject: prepared.bbox,
      timingsMs: timings,
    },
  };
}
