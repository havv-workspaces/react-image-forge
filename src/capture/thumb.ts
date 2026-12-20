import type { Thumb } from "./qc";

export const MAX_PHOTO_BYTES = 50 * 1024 * 1024;
/** The quality checks look at a picture whose long side is at most this many pixels. */
export const QC_LONG_SIDE = 512;

/** Closed error codes (never free text): the page maps them to translated messages. */
export type PhotoError = "too_large" | "unsupported";

export interface PhotoRead {
  thumb: Thumb;
  /** Size of the photo itself, after the camera's rotation is applied. */
  width: number;
  height: number;
  /** A small picture to show in the list; the original file is never kept. */
  preview: Blob;
}

/** Decodes a photo in the page (nothing is uploaded) and makes the small copy the quality checks measure. */
export async function readPhoto(file: File): Promise<PhotoRead> {
  if (file.size > MAX_PHOTO_BYTES) throw new Error("too_large" satisfies PhotoError);
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("unsupported" satisfies PhotoError);
  }
  try {
    const { width, height } = bmp;
    const scale = Math.min(1, QC_LONG_SIDE / Math.max(width, height));
    const tw = Math.max(1, Math.round(width * scale)), th = Math.max(1, Math.round(height * scale));
    const canvas = new OffscreenCanvas(tw, th);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("unsupported" satisfies PhotoError);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, tw, th);
    const data = ctx.getImageData(0, 0, tw, th);
    const preview = await canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
    return { thumb: { rgba: data.data, width: tw, height: th }, width, height, preview };
  } finally {
    bmp.close();
  }
}
