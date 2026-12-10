import { MAX_FILE_BYTES } from "./state";

/** Formats every supported browser can show in an <img>; SVG is deliberately left out (untrusted markup). */
export const DECODABLE: ReadonlySet<string> = new Set(["png", "jpeg", "webp", "gif", "bmp", "avif"]);

/** Previews are decoded in a worker, so only the input limit applies. */
export function thumbnailable(file: { size: number }, src: string | undefined): boolean {
  return src !== undefined && DECODABLE.has(src) && file.size <= MAX_FILE_BYTES;
}
