/** Formats every supported browser can show in an <img>; SVG is deliberately left out (untrusted markup). */
const DECODABLE: ReadonlySet<string> = new Set(["png", "jpeg", "webp", "gif", "bmp", "avif"]);

/** Larger files get the icon: a thumbnail would make the main thread decode the whole image. */
export const THUMB_MAX_BYTES = 8 * 1024 * 1024;

export function thumbnailable(file: { size: number }, src: string | undefined): boolean {
  return src !== undefined && DECODABLE.has(src) && file.size <= THUMB_MAX_BYTES;
}
