/** Same pixel limit as the converter (50 MP): larger images never get a preview. */
export const MAX_THUMB_PIXELS = 50_000_000;

/** How much of a file is read to find its size (a JPEG frame header can follow large EXIF blocks). */
export const PEEK_BYTES = 256 * 1024;

export interface Size {
  width: number;
  height: number;
}

const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const u16le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const u32be = (b: Uint8Array, i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
const u32le = (b: Uint8Array, i: number) => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24)) >>> 0;
const tag = (b: Uint8Array, i: number, s: string) => s.length + i <= b.length && [...s].every((c, k) => b[i + k] === c.charCodeAt(0));

/** Width and height from the file header alone (PNG, GIF, BMP, WebP, JPEG); null when not readable. */
export function peekDimensions(b: Uint8Array): Size | null {
  if (b.length >= 24 && b[0] === 137 && tag(b, 1, "PNG")) return { width: u32be(b, 16), height: u32be(b, 20) };
  if (b.length >= 10 && tag(b, 0, "GIF8")) return { width: u16le(b, 6), height: u16le(b, 8) };
  if (b.length >= 26 && tag(b, 0, "BM")) return { width: u32le(b, 18), height: Math.abs(u32le(b, 22) | 0) };
  if (b.length >= 30 && tag(b, 0, "RIFF") && tag(b, 8, "WEBP")) return peekWebp(b);
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) return peekJpeg(b);
  return null;
}

function peekWebp(b: Uint8Array): Size | null {
  if (tag(b, 12, "VP8X") && b.length >= 30) {
    return { width: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), height: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)) };
  }
  if (tag(b, 12, "VP8 ") && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  }
  if (tag(b, 12, "VP8L") && b.length >= 25 && b[20] === 0x2f) {
    const bits = u32le(b, 21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  return null;
}

function peekJpeg(b: Uint8Array): Size | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: u16be(b, i + 7), height: u16be(b, i + 5) };
    }
    i += 2 + u16be(b, i + 2);
  }
  return null;
}

export interface ThumbPlan {
  /** Decode size, or null to decode at the original size. */
  resize: Size | null;
  /** Final canvas: the centre crop of the decoded image. */
  out: Size;
}

/**
 * The short side becomes `target` (never upscaled, never below 1 px) and the long side is cropped to twice the
 * target, so even a panorama stays small.
 */
export function planThumb(width: number, height: number, target: number): ThumbPlan {
  const scale = Math.min(1, target / Math.min(width, height));
  const resize = scale < 1 ? { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) } : null;
  const decoded = resize ?? { width, height };
  return { resize, out: { width: Math.min(decoded.width, target * 2), height: Math.min(decoded.height, target * 2) } };
}
