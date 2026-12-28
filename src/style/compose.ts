// The strength slider: the look laid over the original, no model run again.

export function mix(original: Uint8ClampedArray, styled: Uint8ClampedArray, strength: number): Uint8ClampedArray {
  const k = strength < 0 ? 0 : strength > 1 ? 1 : strength;
  const out = new Uint8ClampedArray(original.length);
  for (let i = 0; i < out.length; i += 4) {
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(original[i + c]! + (styled[i + c]! - original[i + c]!) * k);
    out[i + 3] = original[i + 3]!;
  }
  return out;
}
