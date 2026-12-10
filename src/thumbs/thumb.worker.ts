/// <reference lib="webworker" />
import type { ThumbRequest, ThumbResponse } from "./client";
import { MAX_THUMB_PIXELS, PEEK_BYTES, peekDimensions, planThumb } from "./dimensions";

const scope = self as unknown as DedicatedWorkerGlobalScope;

/** Formats whose size cannot be read from the header (AVIF): decoded only when small. */
const UNKNOWN_SIZE_MAX_BYTES = 8 * 1024 * 1024;

async function render(bitmap: ImageBitmap, outW: number, outH: number): Promise<{ blob: Blob; width: number; height: number }> {
  try {
    const width = Math.min(bitmap.width, outW);
    const height = Math.min(bitmap.height, outH);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    // Centre crop.
    ctx.drawImage(bitmap, (bitmap.width - width) / 2, (bitmap.height - height) / 2, width, height, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
    return { blob, width, height };
  } finally {
    bitmap.close();
  }
}

/** Short side = 2 x the CSS box (sharp on dense screens); the long side is cropped to 4 x so a panorama stays small. */
async function makeThumb(file: File, size: number): Promise<{ blob: Blob; width: number; height: number }> {
  const target = size * 2;
  const dims = peekDimensions(new Uint8Array(await file.slice(0, PEEK_BYTES).arrayBuffer()));
  if (dims) {
    // Refuse before decoding: a tiny file can declare a gigantic canvas.
    if (dims.width < 1 || dims.height < 1 || dims.width * dims.height > MAX_THUMB_PIXELS) throw new Error("too many pixels");
    const plan = planThumb(dims.width, dims.height, target);
    const bitmap = plan.resize
      ? await createImageBitmap(file, { resizeWidth: plan.resize.width, resizeHeight: plan.resize.height, resizeQuality: "medium" })
      : await createImageBitmap(file);
    return render(bitmap, plan.out.width, plan.out.height);
  }
  if (file.size > UNKNOWN_SIZE_MAX_BYTES) throw new Error("size unknown and file large");
  let bitmap = await createImageBitmap(file, { resizeWidth: target, resizeQuality: "medium" });
  if (bitmap.height < target) {
    // Landscape: the short side is the height; decode again scaled by it.
    bitmap.close();
    bitmap = await createImageBitmap(file, { resizeHeight: target, resizeQuality: "medium" });
  }
  return render(bitmap, target * 2, target * 2);
}

scope.onmessage = async (e: MessageEvent<ThumbRequest>) => {
  const { id, file, size } = e.data;
  let res: ThumbResponse;
  try {
    res = { id, ok: true, ...(await makeThumb(file, size)) };
  } catch {
    res = { id, ok: false };
  }
  scope.postMessage(res);
};
