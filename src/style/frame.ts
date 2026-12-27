// The square the portrait style works on, in picture pixels. It always lies inside the picture.

export interface Frame {
  x: number;
  y: number;
  side: number;
}

const MIN_SIDE = 64;

const within = (v: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, v)));

function fit(x: number, y: number, side: number, w: number, h: number): Frame {
  const s = within(side, Math.min(MIN_SIDE, w, h), Math.min(w, h));
  return { x: within(x, 0, w - s), y: within(y, 0, h - s), side: s };
}

/** Where a face usually is: in the middle, above the centre. */
export function firstFrame(w: number, h: number): Frame {
  const side = Math.min(w, h) * 0.6;
  return fit((w - side) / 2, (h - side) / 12, side, w, h);
}

export const moveFrame = (f: Frame, dx: number, dy: number, w: number, h: number): Frame => fit(f.x + dx, f.y + dy, f.side, w, h);

/** Grows or shrinks around the middle. */
export function resizeFrame(f: Frame, side: number, w: number, h: number): Frame {
  const s = within(side, Math.min(MIN_SIDE, w, h), Math.min(w, h));
  return fit(f.x + (f.side - s) / 2, f.y + (f.side - s) / 2, s, w, h);
}
