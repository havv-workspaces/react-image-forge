// Lossy WebP via OffscreenCanvas. Browsers that cannot encode WebP on canvas (Safari)
// silently return image/png, so every result is checked by blob.type and never trusted.

let cached: Promise<boolean> | null = null;

/** Test-only: forget the cached detection result (the cache is per realm/worker). */
export function __resetWebpCacheForTests(): void {
  cached = null;
}

/** Free the canvas backing store early (helps on some browsers); never throws. */
function release(c: OffscreenCanvas): void {
  try {
    c.width = 0;
    c.height = 0;
  } catch {
    /* ignore */
  }
}

/** True when OffscreenCanvas can encode lossy image/webp. One shared in-flight probe. */
export function detectLossyWebp(): Promise<boolean> {
  cached ??= (async () => {
    let c: OffscreenCanvas | undefined;
    try {
      if (typeof OffscreenCanvas === "undefined") return false;
      c = new OffscreenCanvas(1, 1);
      c.getContext("2d");
      const blob = await c.convertToBlob({ type: "image/webp", quality: 0.8 });
      return blob.type === "image/webp";
    } catch {
      return false;
    } finally {
      if (c) release(c);
    }
  })();
  return cached;
}

/** Encode via OffscreenCanvas; null when the browser cannot produce WebP. */
export async function encodeWebpLossy(img: ImageData, quality: number): Promise<Blob | null> {
  let c: OffscreenCanvas | undefined;
  try {
    const q = Math.min(100, Math.max(1, quality)) / 100;
    c = new OffscreenCanvas(img.width, img.height);
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.putImageData(img, 0, 0);
    const blob = await c.convertToBlob({ type: "image/webp", quality: q });
    return blob.type === "image/webp" ? blob : null;
  } catch {
    return null;
  } finally {
    if (c) release(c);
  }
}
