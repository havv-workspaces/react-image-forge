// Small pure helpers for the multi-photo (HQ) path: which directions the cameras leave uncovered, how big the working
// copy of a photo is, and the two EXIF facts the reconstruction needs (orientation, focal length). Bounds-checked: the
// bytes come from a file the user picked.

export interface Gap {
  fromDeg: number;
  toDeg: number;
  spanDeg: number;
}

/** Stretches of the circle wider than `maxGapDeg` between neighbouring camera azimuths, widest first. */
export function coverageGaps(azimuthsDeg: readonly number[], maxGapDeg: number): Gap[] {
  if (azimuthsDeg.length === 0) return [{ fromDeg: 0, toDeg: 360, spanDeg: 360 }];
  const a = azimuthsDeg.map((d) => ((d % 360) + 360) % 360).sort((x, y) => x - y);
  const gaps: Gap[] = [];
  for (let i = 0; i < a.length; i++) {
    const from = a[i]!;
    const to = i + 1 < a.length ? a[i + 1]! : a[0]! + 360;
    if (to - from > maxGapDeg) gaps.push({ fromDeg: from, toDeg: to, spanDeg: to - from });
  }
  return gaps.sort((x, y) => y.spanDeg - x.spanDeg);
}

/** Size with the long side at most `limit` px (never enlarged), ratio kept. */
export function fitWithin(width: number, height: number, limit: number): { width: number; height: number } {
  const k = Math.min(1, limit / Math.max(width, height));
  return k === 1 ? { width, height } : { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

export interface Exif {
  /** 1..8 as in the EXIF standard (6 = rotate 90 degrees clockwise to display). */
  orientation?: number;
  focal35mm?: number;
}

export function readJpegExif(bytes: Uint8Array): Exif {
  try {
    return parse(bytes);
  } catch {
    return {};
  }
}

function parse(b: Uint8Array): Exif {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return {};
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 2;
  while (p + 4 <= b.length && b[p] === 0xff) {
    const marker = b[p + 1]!;
    if (marker === 0xd9 || marker === 0xda) return {};
    const len = v.getUint16(p + 2);
    if (len < 2 || p + 2 + len > b.length) return {};
    if (marker === 0xe1 && len >= 16 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66 && b[p + 8] === 0 && b[p + 9] === 0) {
      return tiff(v, p + 10, p + 2 + len);
    }
    p += 2 + len;
  }
  return {};
}

function tiff(v: DataView, base: number, end: number): Exif {
  if (base + 8 > end) return {};
  const little = v.getUint16(base) === 0x4949;
  if (!little && v.getUint16(base) !== 0x4d4d) return {};
  if (v.getUint16(base + 2, little) !== 42) return {};
  const out: Exif = {};
  const readIfd = (off: number, onEntry: (tag: number, type: number, valueAt: number) => void) => {
    const at = base + off;
    if (off < 8 || at + 2 > end) return;
    const n = Math.min(v.getUint16(at, little), 256);
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      if (e + 12 > end) return;
      onEntry(v.getUint16(e, little), v.getUint16(e + 2, little), e + 8);
    }
  };
  let exifIfd = 0;
  readIfd(v.getUint32(base + 4, little), (tag, type, at) => {
    if (tag === 0x0112 && type === 3) {
      const o = v.getUint16(at, little);
      if (o >= 1 && o <= 8) out.orientation = o;
    } else if (tag === 0x8769 && type === 4) exifIfd = v.getUint32(at, little);
  });
  if (exifIfd) {
    readIfd(exifIfd, (tag, type, at) => {
      if (tag === 0xa405 && type === 3) {
        const f = v.getUint16(at, little);
        if (f > 0) out.focal35mm = f;
      }
    });
  }
  return out;
}
