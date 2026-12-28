// Makes a look from the picture and, for a model style, the planes the model gave. Pure pixel code.
import type { StyleOutput } from "./run-model";
import { keepColours, recolour } from "./lab";
import { oil, watercolour } from "./paint";
import { pixelArt } from "./pixelart";
import { sample, toRgb, toRgba, type Rgb } from "./pixels";
import type { StyleId, StyleOptions } from "./styles";
import { cartoon, comic } from "./toon";

export interface RenderRequest {
  style: StyleId;
  /** The picture at the size the result will have. */
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  planes?: StyleOutput;
  options: StyleOptions;
}

const LINE_WEIGHT = { cartoon: 1.6, comic: 1.2 } as const;

/** Plane(s) stretched to `w` x `h`; `get(channel)` reads the source. */
function stretch(planes: StyleOutput, w: number, h: number, channel: (at: number) => Float32Array, step = 1, offset = 0): Float32Array {
  const out = new Float32Array(w * h);
  const source = channel(0);
  for (let y = 0; y < h; y++) {
    const sy = ((y + 0.5) * planes.height) / h - 0.5;
    for (let x = 0; x < w; x++) out[y * w + x] = sample(source, planes.width, planes.height, ((x + 0.5) * planes.width) / w - 0.5, sy, step, offset);
  }
  return out;
}

/** Three channels of a model's output as an Rgb of the picture's size; `read` turns a value into 0..1. */
function modelRgb(planes: StyleOutput, w: number, h: number, layout: "chw" | "hwc", read: (v: number) => number): Rgb {
  const n = planes.width * planes.height;
  const data = new Float32Array(w * h * 3);
  for (let c = 0; c < 3; c++) {
    const plane = layout === "chw" ? stretch(planes, w, h, () => planes.data.subarray(c * n, (c + 1) * n)) : stretch(planes, w, h, () => planes.data, 3, c);
    for (let i = 0; i < plane.length; i++) data[i * 3 + c] = Math.max(0, Math.min(1, read(plane[i]!)));
  }
  return { data, width: w, height: h };
}

export function render({ style, rgba, width, height, planes, options }: RenderRequest): Uint8ClampedArray {
  const alpha = new Uint8ClampedArray(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3]!;
  const picture = () => toRgb(rgba, width, height);
  const paint = (img: Rgb) => toRgba(img, alpha);
  if (style === "oil") return paint(oil(picture(), options.brush));
  if (style === "watercolour") return paint(watercolour(picture(), options.brush + 1));
  if (style === "pixel") return paint(pixelArt(picture(), options.cells, options.colours));
  if (!planes) throw new Error("ai_failed");
  if (style === "colour") return recolour(rgba, width, height, planes.data, planes.width);
  if (style === "portrait") return paint(modelRgb(planes, width, height, "chw", (v) => v * 0.5 + 0.5));
  if (style === "painter") {
    const painted = modelRgb(planes, width, height, "hwc", (v) => v);
    return paint(options.paintingColours ? painted : keepColours(rgba, painted));
  }
  const lines = stretch(planes, width, height, () => planes.data);
  if (style === "cartoon") return paint(cartoon(picture(), lines, LINE_WEIGHT.cartoon * options.weight));
  if (style === "comic") return paint(comic(picture(), lines, LINE_WEIGHT.comic * options.weight));
  const data = new Float32Array(width * height * 3);
  for (let i = 0; i < lines.length; i++) data.fill(Math.max(0, Math.min(1, lines[i]!)), i * 3, i * 3 + 3);
  return paint({ data, width, height });
}
