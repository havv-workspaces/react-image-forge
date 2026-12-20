import type { QcLevel } from "./qc";

export interface Pickable {
  id: string;
  level: QcLevel;
  sharpness: number;
}

/** Fast 3D uses one photo: the sharpest of those that were not refused (the first one on a tie). */
export function pickMain(items: readonly Pickable[]): string | null {
  let best: Pickable | null = null;
  for (const it of items) if (it.level !== "error" && (best === null || it.sharpness > best.sharpness)) best = it;
  return best?.id ?? null;
}

/** The photo to use: the person's choice while it is still usable, otherwise the best one. */
export function resolveMain(items: readonly Pickable[], picked: string | null): string | null {
  const chosen = items.find((i) => i.id === picked);
  return chosen && chosen.level !== "error" ? chosen.id : pickMain(items);
}
