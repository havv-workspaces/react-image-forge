// Puts the model's pixels into the crop, only inside the hole, with a soft inner edge.
import { distanceToSet } from "../lib/distance";

/** Pixels over which the fill goes from the original to the model. */
const FEATHER = 3;

export function blend(before: Uint8ClampedArray, painted: Uint8ClampedArray, hole: Uint8Array, side: number): Uint8ClampedArray {
  const kept = hole.map((v) => (v ? 0 : 1));
  const d = distanceToSet(kept, side, side);
  const out = before.slice();
  for (let i = 0; i < hole.length; i++) {
    if (!hole[i]) continue;
    const weight = Math.min(1, d[i]! / FEATHER);
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(before[i * 4 + c]! * (1 - weight) + painted[i * 4 + c]! * weight);
  }
  return out;
}
