// Which of the worker's two session caches a job uses: colourising runs on the CPU, everything else on the runtime's
// own providers. Both share one wasm heap, so the one not in use is emptied.
import { STYLE_MODELS } from "./models";

export function runsOnCpu(op: string, payload: unknown): boolean {
  const model = (payload as { model?: unknown } | undefined)?.model;
  return (op === "style" && model === "colour") || (op === "prefetch" && model === STYLE_MODELS.colour.id);
}

export async function pickCache<T extends { dispose(): Promise<void> }>(onCpu: boolean, main: T, cpu: T): Promise<T> {
  await (onCpu ? main : cpu).dispose();
  return onCpu ? cpu : main;
}
