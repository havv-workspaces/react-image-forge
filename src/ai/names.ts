// Names and limits for AI results (pure, so they are tested without the UI).
import { AI_MAX_OUTPUT_PIXELS } from "./models";

import type { AiKind } from "./jobsState";
export type { AiKind } from "./jobsState";

/** `<name>.nobg.png` for a cut-out, `<name>@2x.png` / `@4x.png` for an enlargement (the original's folder and extension dropped). */
export function aiFileName(original: string, kind: AiKind): string {
  const leaf = original.split(/[\\/]/).pop() ?? "";
  const dot = leaf.lastIndexOf(".");
  const base = (dot >= 0 ? leaf.slice(0, dot) : leaf) || "image";
  const suffix = kind === "removeBg" ? ".nobg" : kind === "stickerCut" ? ".cut" : kind === "upscale2" ? "@2x" : "@4x";
  return `${base}${suffix}.png`;
}

/** The jobs a tab of the workbench shows (sticker cuts belong to the Sticker tab only). */
export const kindsOf = (tab: "removeBg" | "upscale"): readonly AiKind[] => (tab === "removeBg" ? ["removeBg"] : ["upscale2", "upscale4"]);

/** Whether an enlargement stays within the output limit; an unknown size is allowed here and checked by the worker. */
export function upscaleAllowed(width: number | undefined, height: number | undefined, factor: 2 | 4): boolean {
  if (width === undefined || height === undefined) return true;
  return width * height * factor * factor <= AI_MAX_OUTPUT_PIXELS;
}
