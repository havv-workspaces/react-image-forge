// Task 2 owns this file: minimal stub, Task 2 replaces it with the real detection/encoder + tests.

let cached: Promise<boolean> | null = null;

/** True when OffscreenCanvas can encode lossy image/webp. */
export function detectLossyWebp(): Promise<boolean> {
  cached ??= (async () => {
    try {
      if (typeof OffscreenCanvas === "undefined") return false;
      const c = new OffscreenCanvas(1, 1);
      const blob = await c.convertToBlob({ type: "image/webp", quality: 0.5 });
      return blob.type === "image/webp";
    } catch {
      return false;
    }
  })();
  return cached;
}

/** Encode via OffscreenCanvas; null when the browser cannot produce WebP. */
export async function encodeWebpLossy(img: ImageData, quality: number): Promise<Blob | null> {
  try {
    const c = new OffscreenCanvas(img.width, img.height);
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.putImageData(img, 0, 0);
    const blob = await c.convertToBlob({ type: "image/webp", quality: quality / 100 });
    return blob.type === "image/webp" ? blob : null;
  } catch {
    return null;
  }
}
