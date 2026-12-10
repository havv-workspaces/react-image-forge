// The painted background of the current theme. The logic (checking the manifest, choosing and remembering a variant,
// applying it) lives in react-shared; this file only says which themes and where the pictures are.
import { createBackgroundKit } from "@workspaces/shared";
import { THEMES } from "./themes";

export const VARIANT_COUNT = 2;

export const { pickVariant, nextVariant, parseManifest, availableVariants, createManifestLoader, backgroundUrls, loadVariant, saveVariant, applyBackground } = createBackgroundKit({
  themes: THEMES,
  variants: VARIANT_COUNT,
  manifestUrl: "/backgrounds/backgrounds.json",
  baseUrl: "/backgrounds",
  storagePrefix: "bg:",
});
/** One loader for the page: the manifest is fetched once, and a failure is retried later. */
export const loadManifest = createManifestLoader();
export type { BackgroundManifest, BackgroundUrls } from "@workspaces/shared";
