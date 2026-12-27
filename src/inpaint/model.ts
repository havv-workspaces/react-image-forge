// The object-removal model's contract (LaMa, read from its graph, see docs/models.md): RGB in 0..1 and a mask where
// 1 means remove, both 512 x 512; the output is RGB in 0..255.
import type { JobDeps } from "../ai/jobs";
import { normalizeToTensor } from "../ai/preprocess";
import { blend } from "./composite";
import { growHole, shrinkMask } from "./crop";

const SIZE = 512;

export interface InpaintDeps {
  resize: JobDeps["resize"];
  /** Inputs in the order image, mask; the model's first output comes back. */
  run(inputs: { data: Float32Array; dims: number[] }[]): Promise<Float32Array>;
}

/** A mask grown by one cell in every direction. */
function widen(mask: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!mask[y * size + x]) continue;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(size - 1, y + 1); ny++) out.fill(1, ny * size + Math.max(0, x - 1), ny * size + Math.min(size - 1, x + 1) + 1);
    }
  }
  return out;
}

/** A crop with its selection removed; pixels outside the grown selection are the originals. */
export async function fillPatch(deps: InpaintDeps, rgba: Uint8ClampedArray, selection: Uint8Array, side: number): Promise<Uint8ClampedArray> {
  const hole = growHole(selection, side);
  return blend(rgba, await paintPatch(deps, rgba, hole, side), hole, side);
}

/** The model's picture of a crop with the hole filled, at the crop's size. Only the hole is meant to be used. */
export async function paintPatch(deps: InpaintDeps, rgba: Uint8ClampedArray, hole: Uint8Array, side: number): Promise<Uint8ClampedArray> {
  const small = side === SIZE ? rgba : deps.resize(rgba, side, side, SIZE, SIZE);
  // a shrunk crop mixes the object's colour into the pixels around it: one more cell is painted over
  const mask = Float32Array.from(side === SIZE ? hole : widen(shrinkMask(hole, side, SIZE), SIZE));
  const out = await deps.run([
    { data: normalizeToTensor(small, SIZE, SIZE, [0, 0, 0], [1, 1, 1]), dims: [1, 3, SIZE, SIZE] },
    { data: mask, dims: [1, 1, SIZE, SIZE] },
  ]);
  const n = SIZE * SIZE;
  if (out.length !== 3 * n) throw new Error("ai_failed");
  const painted = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    painted[i * 4] = out[i]!;
    painted[i * 4 + 1] = out[n + i]!;
    painted[i * 4 + 2] = out[2 * n + i]!;
    painted[i * 4 + 3] = 255;
  }
  return side === SIZE ? painted : deps.resize(painted, SIZE, SIZE, side, side);
}
