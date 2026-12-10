import { CpuPreview, type PreviewWasm } from "./cpuPreview";
import { GpuPreview } from "./gpu/pipeline";
import type { Recipe } from "./recipe";

export type PreviewMode = "gpu" | "cpu";

/** Longest side of the picture the editor previews; the export always uses the full image. */
export const PREVIEW_LONG_SIDE = 1600;

export interface Preview {
  readonly mode: PreviewMode;
  readonly canvas: HTMLCanvasElement;
  render(recipe: Recipe): void;
  readPixels(): Promise<{ width: number; height: number; data: Uint8Array }>;
  /** Called when the mode changes (the GPU was lost: the preview carries on on the CPU, on a new canvas). */
  onModeChange(cb: (mode: PreviewMode, canvas: HTMLCanvasElement) => void): void;
  /** Tests: lose the GPU now. */
  loseGpuForTest(): void;
  dispose(): void;
}

function rgbaOf(source: ImageBitmap): Uint8Array {
  const c = new OffscreenCanvas(source.width, source.height);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no_2d_context");
  ctx.drawImage(source, 0, 0);
  const d = ctx.getImageData(0, 0, source.width, source.height).data;
  return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
}

/**
 * Previews on the GPU when there is one, on the CPU otherwise, and falls back to the CPU silently if the GPU is lost
 * (a canvas cannot change its context type, so the preview then gets a new canvas inside `host`).
 * `source` is already scaled to the preview size.
 */
export async function createPreview(host: HTMLElement, source: ImageBitmap, wasm: PreviewWasm, opts: { forceCpu?: boolean } = {}): Promise<Preview> {
  const newCanvas = (): HTMLCanvasElement => {
    const c = document.createElement("canvas");
    c.className = "editor__canvas";
    host.replaceChildren(c);
    return c;
  };
  let listener: ((m: PreviewMode, c: HTMLCanvasElement) => void) | null = null;
  let last: Recipe | null = null;
  let disposed = false;

  let canvas = newCanvas();
  let gpu = opts.forceCpu ? null : await GpuPreview.create(canvas, source, wasm);
  let cpu: CpuPreview | null = null;
  let mode: PreviewMode = gpu ? "gpu" : "cpu";

  const toCpu = () => {
    if (disposed) return;
    gpu = null;
    canvas = newCanvas();
    cpu = new CpuPreview(canvas, { width: source.width, height: source.height, rgba: rgbaOf(source) }, wasm);
    mode = "cpu";
    if (last) cpu.render(last);
    listener?.(mode, canvas);
  };
  if (!gpu) {
    // the canvas that failed to get a WebGPU context may be unusable for 2d: start from a fresh one
    canvas = newCanvas();
    cpu = new CpuPreview(canvas, { width: source.width, height: source.height, rgba: rgbaOf(source) }, wasm);
  } else {
    void gpu.lost.then(() => {
      if (mode === "gpu") toCpu();
    });
  }

  return {
    get mode() {
      return mode;
    },
    get canvas() {
      return canvas;
    },
    render(recipe) {
      last = recipe;
      if (disposed) return;
      if (gpu && !gpu.isLost) {
        try {
          gpu.render(recipe);
          return;
        } catch {
          toCpu(); // renders `last` (this recipe) on the CPU
          return;
        }
      }
      if (mode === "gpu") {
        toCpu();
        return;
      }
      cpu?.render(recipe);
    },
    readPixels: () => (gpu && !gpu.isLost ? gpu.readPixels() : cpu ? cpu.readPixels() : Promise.reject(new Error("not_rendered"))),
    onModeChange(cb) {
      listener = cb;
    },
    loseGpuForTest() {
      gpu?.loseForTest();
    },
    dispose() {
      disposed = true;
      gpu?.dispose();
      gpu = null;
      cpu = null;
      host.replaceChildren();
    },
  };
}
