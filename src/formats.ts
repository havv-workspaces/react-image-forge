/**
 * Format matrix mirrored from the Rust core (`formats()` in the wasm package). Hard-coded so the
 * main thread never has to load a second copy of the wasm module just to fill a <select>.
 */
export const WRITABLE_FORMATS = ["jpeg", "png", "webp", "avif", "gif", "bmp", "ico", "tiff", "tga", "qoi", "pnm"] as const;

/** Targets with a quality setting. */
export const LOSSY_TARGETS: ReadonlySet<string> = new Set(["jpeg", "webp", "avif"]);

export const ACCEPT = [
  "image/jpeg", "image/png", "image/webp", "image/avif", "image/gif", "image/bmp", "image/x-icon",
  "image/vnd.microsoft.icon", "image/tiff", "image/x-tga", "image/svg+xml",
  ".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".bmp", ".ico", ".tif", ".tiff", ".tga", ".qoi",
  ".pnm", ".pbm", ".pgm", ".ppm", ".svg",
].join(",");

const LABELS: Record<string, string> = { webp: "WebP" };
export const formatLabel = (name: string): string => LABELS[name] ?? name.toUpperCase();
