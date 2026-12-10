import { readChoice, writeChoice } from "@workspaces/shared";
import type { BackgroundChoice } from "./models";

export interface ModelEnv {
  webgpu: boolean;
  jspi: boolean;
  /** What the user chose last time, if anything. */
  stored: BackgroundChoice | null;
}

/**
 * The background model to offer first. An explicit choice wins. Otherwise only a device that runs it on the GPU
 * (WebGPU with JSPI) gets the 170 MB model; phones and CPU-only browsers get the 4.4 MB one, so nobody is made to
 * download 170 MB for a result that would also be slow on their CPU.
 */
export function chooseBackgroundModel(env: ModelEnv): BackgroundChoice {
  if (env.stored) return env.stored;
  return env.webgpu && env.jspi ? "quality" : "fast";
}

const KEY = "ai:bgmodel";
const CHOICES = ["quality", "fast"] as const;

export const loadBackgroundChoice = (): BackgroundChoice | null => readChoice(KEY, CHOICES);
export const saveBackgroundChoice = (choice: BackgroundChoice): void => writeChoice(KEY, choice);

/** What this page can do, for `chooseBackgroundModel` (the same checks the AI worker makes). */
export function pageModelEnv(): Omit<ModelEnv, "stored"> {
  return {
    webgpu: typeof navigator !== "undefined" && (navigator as { gpu?: unknown }).gpu !== undefined,
    jspi: typeof WebAssembly !== "undefined" && "Suspending" in WebAssembly,
  };
}
