import { PRESETS, type PresetId, type Vec3 } from "./presets";

export type LightingId = "studio-soft" | "studio-hard" | "outdoor";
export const LIGHTINGS: LightingId[] = ["studio-soft", "studio-hard", "outdoor"];

export type Background = { kind: "transparent" } | { kind: "color"; hex: string };

/** What the user chose for the scene. `preset` / `null` mean "whatever the export preset says". */
export interface Look {
  lighting: LightingId;
  background: { kind: "preset" } | Background;
  groundShadow: boolean | null;
}
export const DEFAULT_LOOK: Look = { lighting: "studio-soft", background: { kind: "preset" }, groundShadow: null };

const HEX = /^#[0-9a-fA-F]{6}$/;

/** The background and shadow to draw for a preset, after the user's own choices. */
export function resolveLook(look: Look, preset: PresetId): { lighting: LightingId; background: Background; groundShadow: boolean } {
  const p = PRESETS[preset];
  let background: Background = p.background;
  if (look.background.kind === "transparent") background = { kind: "transparent" };
  else if (look.background.kind === "color") background = { kind: "color", hex: HEX.test(look.background.hex) ? look.background.hex : "#ffffff" };
  return { lighting: look.lighting, background, groundShadow: look.groundShadow ?? p.groundShadow };
}

export const MIN_ELEVATION_DEG = -10;
export const MAX_ELEVATION_DEG = 80;

/** Azimuth and elevation (degrees) of a camera position seen from its target: the inverse of `cameraPose`. */
export function specFromPosition(position: Vec3, target: Vec3): { azimuthDeg: number; elevationDeg: number } {
  const dx = position[0] - target[0];
  const dy = position[1] - target[1];
  const dz = position[2] - target[2];
  const az = (Math.atan2(dx, dz) * 180) / Math.PI;
  const el = (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI;
  return { azimuthDeg: (az + 360) % 360, elevationDeg: Math.min(MAX_ELEVATION_DEG, Math.max(MIN_ELEVATION_DEG, el)) };
}

/** Pixel density for the on-screen canvas: 1x while a heavy GPU job runs (keep out of its way), else the screen's, up to 2x. */
export function viewerDpr(busy: boolean, devicePixelRatio: number): number {
  if (busy || !Number.isFinite(devicePixelRatio) || devicePixelRatio < 1) return 1;
  return Math.min(2, devicePixelRatio);
}

/** A look read back from storage: anything unexpected falls back, field by field, to the default (stored data is not trusted). */
export function parseLook(raw: unknown): Look {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const lighting = LIGHTINGS.includes(o.lighting as LightingId) ? (o.lighting as LightingId) : DEFAULT_LOOK.lighting;
  const b = (typeof o.background === "object" && o.background !== null ? o.background : {}) as Record<string, unknown>;
  let background: Look["background"] = DEFAULT_LOOK.background;
  if (b.kind === "transparent") background = { kind: "transparent" };
  else if (b.kind === "color" && typeof b.hex === "string" && HEX.test(b.hex)) background = { kind: "color", hex: b.hex };
  else if (b.kind === "preset") background = { kind: "preset" };
  return { lighting, background, groundShadow: typeof o.groundShadow === "boolean" ? o.groundShadow : null };
}
