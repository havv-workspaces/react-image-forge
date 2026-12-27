// Where the picture sits on screen: screen = picture * scale + (tx, ty).

export interface View {
  scale: number;
  tx: number;
  ty: number;
}

const MAX_SCALE = 8;

/** The whole picture centred in the box; a small one is not enlarged. */
export function fit(imgW: number, imgH: number, boxW: number, boxH: number): View {
  const scale = Math.min(1, boxW / imgW, boxH / imgH);
  return { scale, tx: (boxW - imgW * scale) / 2, ty: (boxH - imgH * scale) / 2 };
}

export const toImage = (v: View, x: number, y: number): [number, number] => [(x - v.tx) / v.scale, (y - v.ty) / v.scale];

/** Zooms about the screen point (x, y), which stays on the same picture pixel. `min` is the fitting scale. */
export function zoomAt(v: View, x: number, y: number, factor: number, min: number): View {
  const scale = Math.min(MAX_SCALE, Math.max(min, v.scale * factor));
  const k = scale / v.scale;
  return { scale, tx: x - (x - v.tx) * k, ty: y - (y - v.ty) * k };
}

export const pan = (v: View, dx: number, dy: number): View => ({ scale: v.scale, tx: v.tx + dx, ty: v.ty + dy });
