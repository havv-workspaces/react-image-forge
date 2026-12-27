// Exact Euclidean distance transform (Felzenszwalb and Huttenlocher), linear in the number of pixels.

/** Larger than any squared distance in a picture we accept, and finite so the parabola maths stays valid. */
const FAR = 1e20;

/** One dimension: `out[q] = min over p of (q - p)^2 + f[p]`. */
function pass(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s: number;
    for (;;) {
      const p = v[k]!;
      s = (f[q]! + q * q - (f[p]! + p * p)) / (2 * q - 2 * p);
      if (s > z[k]!) break;
      k--;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    const p = v[k]!;
    out[q] = (q - p) * (q - p) + f[p]!;
  }
}

/** Distance (between pixel centres) from every pixel to the nearest pixel with `set[i] !== 0`; Infinity when there is none. */
export function distanceToSet(set: Uint8Array, w: number, h: number): Float32Array {
  const squared = new Float64Array(w * h);
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = set[y * w + x] ? 0 : FAR;
    pass(f, h, d, v, z);
    for (let y = 0; y < h; y++) squared[y * w + x] = d[y]!;
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = squared[y * w + x]!;
    pass(f, w, d, v, z);
    for (let x = 0; x < w; x++) out[y * w + x] = d[x]! >= FAR / 2 ? Infinity : Math.sqrt(d[x]!);
  }
  return out;
}
