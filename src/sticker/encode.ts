// Turns a drawn sticker into the file of its platform, within the platform's size budget.
import { searchTarget } from "../forge/target";
import type { Preset } from "./presets";

export interface EncodeDeps {
  /** Lossy WebP at a quality from 1 to 100; null when the browser cannot produce it. */
  lossy(quality: number): Promise<Blob | null>;
  lossless(): Promise<Blob>;
  png(): Promise<Blob>;
}

export async function encodeSticker(deps: EncodeDeps, preset: Preset): Promise<{ blob: Blob; overLimit: boolean }> {
  if (preset.format === "png") return { blob: await deps.png(), overLimit: false };
  const max = preset.maxBytes ?? Number.MAX_SAFE_INTEGER;
  const found = await searchTarget((q) => deps.lossy(q), (b) => b.size, max);
  if (found) return { blob: found.value, overLimit: !found.reached };
  const blob = await deps.lossless();
  return { blob, overLimit: blob.size > max };
}
