import type { AppTheme } from "../themes";
import type { CreateScene } from "./types";

/** One lazy chunk per scene: only the scene of the theme in use is ever downloaded. */
export const SCENE_LOADERS: Record<AppTheme, () => Promise<{ createScene: CreateScene }>> = {
  notebook: () => import("./scenes/notebook"),
  workshop: () => import("./scenes/workshop"),
  starry: () => import("./scenes/starry"),
  terminal: () => import("./scenes/terminal"),
};
