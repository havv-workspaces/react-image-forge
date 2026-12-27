// The ten looks of the Style tab and their settings.
import type { STYLE_MODELS } from "../ai/models";
import type { Frame } from "./frame";

export type StyleId = "pen" | "sketch" | "cartoon" | "comic" | "portrait" | "oil" | "watercolour" | "pixel" | "painter" | "colour";
export type Painting = "starry" | "wave" | "scream" | "klimt";
export const PAINTINGS: readonly Painting[] = ["starry", "wave", "scream", "klimt"];

export interface StyleSpec {
  id: StyleId;
  model?: keyof typeof STYLE_MODELS;
  control?: "brush" | "cells" | "weight" | "painting" | "frame";
}

export const STYLES: readonly StyleSpec[] = [
  { id: "pen", model: "linePen" },
  { id: "sketch", model: "lineSketch" },
  { id: "cartoon", model: "linePen", control: "weight" },
  { id: "comic", model: "lineContour", control: "weight" },
  { id: "portrait", model: "portrait", control: "frame" },
  { id: "oil", control: "brush" },
  { id: "watercolour", control: "brush" },
  { id: "pixel", control: "cells" },
  { id: "painter", model: "painter", control: "painting" },
  { id: "colour", model: "colour" },
];

export const styleSpec = (id: StyleId): StyleSpec => STYLES.find((s) => s.id === id)!;

export interface StyleOptions {
  /** Brush radius in pixels (oil, watercolour). */
  brush: number;
  /** Cells across and colours (pixel art). */
  cells: number;
  colours: number;
  /** How heavy the ink lines are, 1 is the chosen look (cartoon, comic). */
  weight: number;
  painting: Painting;
  /** The square of the portrait; null until a picture is open. */
  frame: Frame | null;
  /** 0 is the original, 1 the look. It runs nothing. */
  strength: number;
}

export const DEFAULT_OPTIONS: StyleOptions = { brush: 4, cells: 128, colours: 24, weight: 1, painting: "starry", frame: null, strength: 1 };

/** The longest side of a result; a smaller picture is never enlarged. */
export const longestSide = (id: StyleId): number => (id === "painter" ? 1024 : id === "colour" ? Infinity : 1600);

/** What the result of `id` depends on: asking twice for the same thing does nothing. */
export function signature(id: StyleId, o: StyleOptions): string {
  const control = styleSpec(id).control;
  const chosen =
    control === "brush" ? [o.brush] : control === "cells" ? [o.cells, o.colours] : control === "weight" ? [o.weight] : control === "painting" ? [o.painting] : control === "frame" ? [o.frame?.x, o.frame?.y, o.frame?.side] : [];
  return [id, ...chosen].join("|");
}
