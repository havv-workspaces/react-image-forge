export type Mode = "convert" | "edit" | "removeBg" | "removeObject" | "sticker" | "upscale" | "capture";
/** The converter's own modes: always shown, in this order. */
export const MODES: readonly Mode[] = ["convert", "edit", "removeBg", "removeObject", "sticker", "upscale"];

/**
 * 3D Capture is built behind a flag so the live converter's tabs do not change until it is ready:
 * shown by `pnpm dev` and by builds made with VITE_CAPTURE=1, hidden in every other build.
 */
export const CAPTURE_ENABLED: boolean = import.meta.env.DEV || import.meta.env.VITE_CAPTURE === "1";

/** The modes to show: the converter's own, plus 3D Capture last when it is enabled. */
export const modesFor = (capture: boolean): readonly Mode[] => (capture ? [...MODES, "capture"] : MODES);

/** Removing a background and upscaling work in their own area and never touch the conversion list. */
export const isAiMode = (mode: Mode): mode is "removeBg" | "upscale" => mode === "removeBg" || mode === "upscale";

/** The mode a key moves to inside the mode bar (arrows wrap, Home and End jump); any other key keeps `current`. */
export function modeFromKey(current: Mode, key: string, modes: readonly Mode[] = MODES): Mode {
  const i = modes.indexOf(current);
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return modes[(i + 1) % modes.length]!;
    case "ArrowLeft":
    case "ArrowUp":
      return modes[(i - 1 + modes.length) % modes.length]!;
    case "Home":
      return modes[0]!;
    case "End":
      return modes[modes.length - 1]!;
    default:
      return current;
  }
}
