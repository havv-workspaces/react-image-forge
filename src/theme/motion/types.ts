/** A canvas-like thing for prerendered sprites (an OffscreenCanvas, or an element canvas where that is missing). */
export interface SpriteCanvas {
  width: number;
  height: number;
  getContext(type: "2d"): CanvasRenderingContext2D | null;
}
export type MakeCanvas = (width: number, height: number) => SpriteCanvas;

/** What a scene gives the motion loop: one frame, and a new canvas size. Frames only draw sprites made at creation. */
export interface SceneDrawer {
  /** `t` is the frame time in ms, `dt` the ms since the previous frame. Draws on a transparent canvas. */
  draw(t: number, dt: number): void;
  resize(width: number, height: number): void;
}
export type CreateScene = (g: CanvasRenderingContext2D, width: number, height: number, make?: MakeCanvas) => SceneDrawer;

export const defaultMake: MakeCanvas = (width, height) => {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h) as unknown as SpriteCanvas;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

/** A small canvas painted once by `paint` (which gets a 2D context); returns the canvas to `drawImage` from. */
export function sprite(make: MakeCanvas, width: number, height: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void): SpriteCanvas {
  const c = make(width, height);
  const g = c.getContext("2d");
  if (g) paint(g, c.width, c.height);
  return c;
}

/** `t` folded into [0, 1) over `periodMs`, whatever t is (huge, negative or not finite). */
export function phase(t: number, periodMs: number): number {
  if (!Number.isFinite(t) || !(periodMs > 0)) return 0;
  const p = (t % periodMs) / periodMs;
  return p < 0 ? p + 1 : p;
}

/** A small reproducible generator for placing things (the look is the same on every visit). */
export function seeded(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

export const TAU = Math.PI * 2;
export const clampSize = (n: number): number => (Number.isFinite(n) ? Math.max(1, Math.min(4096, Math.round(n))) : 1);
