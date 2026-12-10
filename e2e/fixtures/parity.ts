// Test page (served by a throwaway Vite dev server in e2e/editor-parity.spec.ts, never part of the app build):
// runs the real preview modules and the Rust reference on one deterministic picture.
import init, * as wasm from "../../vendor/wasm/image_forge_wasm.js";
import { createPreview, type Preview } from "../../src/editor/preview";
import type { Recipe } from "../../src/editor/recipe";

function picture(w: number, h: number): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  let s = 0x2545f491;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      const o = (y * w + x) * 4;
      px[o] = ((x * 255) / w + (s & 15)) & 255;
      px[o + 1] = ((y * 255) / h + ((s >> 4) & 15)) & 255;
      px[o + 2] = (((x + y) * 255) / (w + h) + ((s >> 8) & 15)) & 255;
      px[o + 3] = 255;
    }
  }
  return px;
}

const W = 256;
const H = 192;
let preview: Preview | null = null;
let modes: string[] = [];

const w = window as unknown as Record<string, unknown>;
w.ready = init().then(() => true);
w.hasGpu = async () => !!(navigator as Navigator & { gpu?: GPU }).gpu && !!(await (navigator as Navigator & { gpu: GPU }).gpu.requestAdapter());

w.open = async (forceCpu: boolean) => {
  await w.ready;
  const px = picture(W, H);
  const bmp = await createImageBitmap(new ImageData(new Uint8ClampedArray(px), W, H), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  preview?.dispose();
  modes = [];
  preview = await createPreview(document.getElementById("host")!, bmp, wasm as never, { forceCpu });
  preview.onModeChange((m) => modes.push(m));
  return preview.mode;
};

/** Max per-channel difference between the preview and the Rust reference for a recipe, plus the sizes. */
w.compare = async (recipe: Recipe) => {
  preview!.render(recipe);
  const got = await preview!.readPixels();
  const ref = (wasm as unknown as { applyRecipePreview(p: Uint8Array, w: number, h: number, r: Recipe): { width: number; height: number; rgba: Uint8Array } }).applyRecipePreview(picture(W, H), W, H, recipe);
  let max = 0;
  if (got.width === ref.width && got.height === ref.height) for (let i = 0; i < ref.rgba.length; i++) max = Math.max(max, Math.abs(got.data[i]! - ref.rgba[i]!));
  return { mode: preview!.mode, max, got: [got.width, got.height], ref: [ref.width, ref.height] };
};

w.loseGpu = async () => {
  preview!.loseGpuForTest();
  for (let i = 0; i < 50 && preview!.mode === "gpu"; i++) await new Promise((r) => setTimeout(r, 50));
  return { mode: preview!.mode, modes, canvasConnected: preview!.canvas.isConnected };
};

/** The host's children and whether the live preview's canvas is still the one on the page. */
w.hostState = () => ({ children: document.getElementById("host")!.children.length, connected: preview!.canvas.isConnected, mode: preview!.mode });
