import { sanitize, type Recipe } from "./recipe";

/** The wasm functions the preview uses (the Rust reference). */
export interface PreviewWasm {
  applyRecipePreview(rgba: Uint8Array, width: number, height: number, recipe: Recipe): { width: number; height: number; rgba: Uint8Array };
  curveLut(recipe: Recipe, n: number): Float32Array;
}

/** Preview by the Rust reference itself (slower than the GPU, exact by construction). */
export class CpuPreview {
  private last: { width: number; height: number; data: Uint8Array } | null = null;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly source: { width: number; height: number; rgba: Uint8Array },
    private readonly wasm: PreviewWasm,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no_2d_context");
    this.ctx = ctx;
  }

  render(input: Recipe): void {
    const out = this.wasm.applyRecipePreview(this.source.rgba, this.source.width, this.source.height, sanitize(input));
    this.canvas.width = out.width;
    this.canvas.height = out.height;
    this.ctx.putImageData(new ImageData(new Uint8ClampedArray(out.rgba.buffer as ArrayBuffer, out.rgba.byteOffset, out.rgba.byteLength), out.width, out.height), 0, 0);
    this.last = { width: out.width, height: out.height, data: out.rgba };
  }

  async readPixels(): Promise<{ width: number; height: number; data: Uint8Array }> {
    if (!this.last) throw new Error("not_rendered");
    return this.last;
  }
}
