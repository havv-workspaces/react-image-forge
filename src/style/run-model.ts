// What the AI worker does for the Style tab: shape the picture for one model, run it, check what comes back.
// The browser pieces (resizing, ONNX Runtime) are handed in. What is made of the planes is the style worker's.
import { STYLE_MODELS } from "../ai/models";
import { normalizeToTensor } from "../ai/preprocess";
import { greyInput } from "./lab";
import { PAINTER_INPUTS } from "./painter-inputs";
import { toRgb, toRgba } from "./pixels";

export type StyleRequest = { rgba: Uint8ClampedArray; width: number; height: number } & (
  | { model: "linePen" | "lineSketch" | "lineContour" | "portrait" | "colour" }
  | { model: "painter"; vectors: Float32Array }
);

/** `line*`: one plane, 1 = paper. `portrait`: CHW, -1..1. `painter`: HWC, 0..1. `colour`: the a and b planes. */
export interface StyleOutput {
  data: Float32Array;
  width: number;
  height: number;
}

type Feeds = Record<string, { data: Float32Array; dims: number[] }>;

export interface StyleDeps {
  resize(rgba: Uint8ClampedArray, width: number, height: number, targetWidth: number, targetHeight: number): Uint8ClampedArray;
  run(id: string, feeds: Feeds): Promise<Float32Array>;
  /** The same on the wasm provider: colourising is wrong on WebGPU. */
  runCpu(id: string, feeds: Feeds): Promise<Float32Array>;
}

const MAX_PIXELS = 16_000_000;
const LONG_SIDE = 1024;
const SQUARE = 512;

const fail = () => new Error("ai_failed");

function check(req: StyleRequest): void {
  const { width: w, height: h, rgba, model } = req;
  const sized = Number.isInteger(w) && Number.isInteger(h) && w >= 1 && h >= 1 && w * h <= MAX_PIXELS;
  if (!sized || !(rgba instanceof Uint8ClampedArray) || rgba.length !== w * h * 4 || !Object.hasOwn(STYLE_MODELS, model)) throw fail();
  if (model === "painter" && !(req.vectors instanceof Float32Array && req.vectors.length === PAINTER_INPUTS.reduce((a, b) => a + b))) throw fail();
}

/** The picture without see-through pixels: a portrait on white, otherwise the nearest colour. */
function opaque({ rgba, width, height, model }: StyleRequest): Uint8ClampedArray {
  if (model !== "portrait") return toRgba(toRgb(rgba, width, height), new Uint8ClampedArray(width * height).fill(255));
  const out = rgba.slice();
  for (let i = 0; i < out.length; i += 4) {
    const a = out[i + 3]! / 255;
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(out[i + c]! * a + 255 * (1 - a));
    out[i + 3] = 255;
  }
  return out;
}

/** At most LONG_SIDE long, both sides multiples of 16. */
function modelSize(w: number, h: number): [number, number] {
  const scale = Math.min(1, LONG_SIDE / Math.max(w, h));
  const side = (v: number) => Math.max(16, Math.round((v * scale) / 16) * 16);
  return [side(w), side(h)];
}

/** RGBA -> HWC, 0 to 1. */
function interleaved(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = rgba[i * 4 + c]! / 255;
  return out;
}

export async function runStyle(deps: StyleDeps, req: StyleRequest): Promise<StyleOutput> {
  check(req);
  const id = STYLE_MODELS[req.model].id;
  const square = req.model === "portrait" || req.model === "colour";
  const [w, h] = square ? [SQUARE, SQUARE] : modelSize(req.width, req.height);
  const small = deps.resize(opaque(req), req.width, req.height, w, h);
  const nchw = (data: Float32Array) => ({ data, dims: [1, 3, h, w] });
  let out: Float32Array;
  let expected: number;
  if (req.model === "painter") {
    const feeds: Feeds = { content: { data: interleaved(small, w, h), dims: [1, h, w, 3] } };
    let at = 0;
    for (const [i, n] of PAINTER_INPUTS.entries()) {
      feeds[`style_${i}`] = { data: req.vectors.slice(at, at + n), dims: [1, n, 1, 1] };
      at += n;
    }
    out = await deps.run(id, feeds);
    expected = w * h * 3;
  } else if (req.model === "colour") {
    out = await deps.runCpu(id, { input: nchw(greyInput(small, w, h)) });
    expected = 2 * w * h;
  } else if (req.model === "portrait") {
    out = await deps.run(id, { input_image: nchw(normalizeToTensor(small, w, h, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5])) });
    expected = 3 * w * h;
  } else {
    out = await deps.run(id, { image: nchw(normalizeToTensor(small, w, h, [0, 0, 0], [1, 1, 1])) });
    expected = w * h;
  }
  if (out.length !== expected) throw fail();
  return { data: out, width: w, height: h };
}
