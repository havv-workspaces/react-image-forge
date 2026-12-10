export type Mode = "convert" | "edit" | "removeBg" | "upscale";
export const MODES: readonly Mode[] = ["convert", "edit", "removeBg", "upscale"];

/** Removing a background and upscaling work in their own area and never touch the conversion list. */
export const isAiMode = (mode: Mode): mode is "removeBg" | "upscale" => mode === "removeBg" || mode === "upscale";

/** The mode a key moves to inside the mode bar (arrows wrap, Home and End jump); any other key keeps `current`. */
export function modeFromKey(current: Mode, key: string): Mode {
  const i = MODES.indexOf(current);
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return MODES[(i + 1) % MODES.length]!;
    case "ArrowLeft":
    case "ArrowUp":
      return MODES[(i - 1 + MODES.length) % MODES.length]!;
    case "Home":
      return MODES[0]!;
    case "End":
      return MODES[MODES.length - 1]!;
    default:
      return current;
  }
}
