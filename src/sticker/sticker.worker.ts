/// <reference lib="webworker" />
// Draws one sticker: decode, find the subject, place it, add the outline, encode. The pixel logic is in render.ts
// (tested without a browser); this file only wires the browser pieces.
import init, * as wasm from "../../vendor/wasm/image_forge_wasm.js";
import { encodeWebpLossy } from "../forge/webp";
import type { RpcRequest, RpcResponse } from "../rpc/client";
import { MAX_FILE_BYTES } from "../state";
import type { RenderRequest, StickerOutput } from "./api";
import { encodeSticker, failAs } from "./encode";
import { PRESETS } from "./presets";
import { dropSpecks, layOver, outline, place, roundCorners, subjectBox, visibleBox, type Box } from "./render";

const MAX_PIXELS = 50_000_000;
/** The subject is looked for on a copy of at most this long side, so a 50 MP photo is never read as pixels. */
const PROBE_SIDE = 2048;

const KNOWN = new Set(["too_large", "too_many_pixels", "corrupt", "no_subject", "bad_options", "encode_failed"]);
/** Only fixed codes leave this worker (never echo text from a library). */
const codeOf = (e: unknown): string => (e instanceof Error && KNOWN.has(e.message) ? e.message : "corrupt");

let ready: Promise<unknown> | null = null;

async function loadWasm(): Promise<void> {
  ready ??= init().catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
}

/** Straight-alpha pixels to PNG or lossless WebP, by the wasm package. */
async function encodeRgba(rgba: Uint8ClampedArray, width: number, height: number, target: "png" | "webp"): Promise<Blob> {
  await loadWasm();
  const out = wasm.convertRgba(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height, { target });
  return new Blob([out as BlobPart], { type: `image/${target}` });
}

function context(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("corrupt");
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

const alphaOf = (rgba: Uint8ClampedArray): Uint8Array => {
  const a = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3]!;
  return a;
};
const setAlpha = (rgba: Uint8ClampedArray, a: Uint8Array) => {
  for (let i = 0; i < a.length; i++) rgba[i * 4 + 3] = a[i]!;
};

/** The part of the picture to use, in its own pixels, and whether it has see-through parts. */
function findSubject(bitmap: ImageBitmap, cut: boolean): { box: Box; transparent: boolean } {
  const f = Math.min(1, PROBE_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * f));
  const h = Math.max(1, Math.round(bitmap.height * f));
  const { ctx } = context(w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  let alpha = alphaOf(ctx.getImageData(0, 0, w, h).data);
  const transparent = alpha.some((a) => a < 255);
  const full = { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
  if (!cut && !transparent) return { box: full, transparent };
  // only cutting looks for a subject; a kept picture uses whatever shows, or its whole frame when nothing does
  if (cut) alpha = dropSpecks(alpha, w, h);
  const b = cut ? subjectBox(alpha, w, h) : visibleBox(alpha, w, h);
  if (!b) {
    if (cut) throw new Error("no_subject");
    return { box: full, transparent };
  }
  const x = Math.floor((b.x * bitmap.width) / w);
  const y = Math.floor((b.y * bitmap.height) / h);
  const right = Math.min(bitmap.width, Math.ceil(((b.x + b.w) * bitmap.width) / w));
  const bottom = Math.min(bitmap.height, Math.ceil(((b.y + b.h) * bitmap.height) / h));
  return { box: { x, y, w: right - x, h: bottom - y }, transparent };
}

async function render(req: RenderRequest): Promise<StickerOutput> {
  const preset = Object.hasOwn(PRESETS, req.target) ? PRESETS[req.target] : null;
  const strokeOk = Number.isInteger(req.stroke) && req.stroke >= 0 && req.stroke <= 24;
  if (!preset || !strokeOk || (req.corners !== "square" && req.corners !== "round") || !(req.file instanceof Blob)) throw new Error("bad_options");
  // a cut-out PNG may be larger than the file it came from, whose size was already checked before cutting
  if (req.file.size > MAX_FILE_BYTES && !req.cut) throw new Error("too_large");
  const bitmap = await createImageBitmap(req.file); // applies the photo's EXIF rotation
  let drawn: ImageData;
  let at: ReturnType<typeof place>;
  let transparent: boolean;
  try {
    if (bitmap.width * bitmap.height > MAX_PIXELS) throw new Error("too_many_pixels");
    const found = findSubject(bitmap, req.cut);
    transparent = found.transparent;
    const { box } = found;
    at = place(box, preset, req.stroke);
    const { ctx } = context(at.canvasW, at.canvasH);
    ctx.drawImage(bitmap, box.x, box.y, box.w, box.h, at.x, at.y, at.w, at.h);
    drawn = ctx.getImageData(0, 0, at.canvasW, at.canvasH);
  } finally {
    bitmap.close();
  }
  const { canvasW: width, canvasH: height, x, y, w, h } = at;
  let alpha = alphaOf(drawn.data);
  if (req.cut) alpha = dropSpecks(alpha, width, height);
  else if (!transparent && req.corners === "round") {
    const corners = roundCorners(w, h);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (y + row) * width + x + col;
        alpha[i] = Math.round((alpha[i]! * corners[row * w + col]!) / 255);
      }
    }
  }
  setAlpha(drawn.data, alpha);
  layOver(drawn.data, outline(alpha, width, height, at.strokePx));

  const { canvas, ctx } = context(width, height);
  ctx.putImageData(drawn, 0, 0);
  const png = () => canvas.convertToBlob({ type: "image/png" });
  const encoded = await failAs("encode_failed", async () =>
    req.as === "png"
      ? { blob: await png(), overLimit: false }
      : encodeSticker({ lossy: (q) => encodeWebpLossy(drawn, q), lossless: () => encodeRgba(drawn.data, width, height, "webp"), png }, preset),
  );
  return { ...encoded, width, height, enlarged: at.scale > 2, transparentInput: !req.cut && transparent };
}

self.onmessage = async (e: MessageEvent<RpcRequest>) => {
  const { id, op, payload } = e.data;
  const reply = (r: RpcResponse) => (self as unknown as Worker).postMessage(r);
  try {
    if (op === "render") reply({ id, ok: true, value: await render(payload as RenderRequest) });
    else if (op === "decode") {
      const { file } = payload as { file: unknown };
      if (!(file instanceof Blob) || file.size > MAX_FILE_BYTES) throw new Error("bad_options");
      await loadWasm();
      const png = wasm.convert(new Uint8Array(await file.arrayBuffer()), { target: "png" });
      reply({ id, ok: true, value: new Blob([png as BlobPart], { type: "image/png" }) });
    } else if (op === "png") {
      const p = payload as { rgba: Uint8ClampedArray; width: number; height: number };
      if (p.width * p.height > MAX_PIXELS || p.rgba.length !== p.width * p.height * 4) throw new Error("bad_options");
      reply({ id, ok: true, value: await failAs("encode_failed", () => encodeRgba(p.rgba, p.width, p.height, "png")) });
    } else reply({ id, ok: false, code: "bad_options" });
  } catch (err) {
    reply({ id, ok: false, code: codeOf(err) });
  }
};
