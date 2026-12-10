import { describe, expect, it } from "vitest";
import { chooseRuntime } from "./ort-runtime";
import { maskToBytes, normalizeToTensor, tensorToRgba, tileToTensor } from "./preprocess";

describe("chooseRuntime", () => {
  it("uses the JSPI build on WebGPU, falling back to wasm inside it, and reports GPU mode", () => {
    expect(chooseRuntime({ webgpu: true, jspi: true, isolated: true, cores: 12 })).toEqual({
      bundle: "jspi",
      providers: ["webgpu", "wasm"],
      mode: "gpu",
      threads: 4,
    });
  });
  it("uses the plain wasm build without WebGPU or without JSPI (slower mode)", () => {
    for (const env of [{ webgpu: false, jspi: true }, { webgpu: true, jspi: false }, { webgpu: false, jspi: false }]) {
      const r = chooseRuntime({ ...env, isolated: true, cores: 8 });
      expect(r).toMatchObject({ bundle: "wasm", providers: ["wasm"], mode: "cpu" });
    }
  });
  it("threads: one without cross-origin isolation, at most four, at least one", () => {
    expect(chooseRuntime({ webgpu: false, jspi: false, isolated: false, cores: 16 }).threads).toBe(1);
    expect(chooseRuntime({ webgpu: false, jspi: false, isolated: true, cores: 2 }).threads).toBe(2);
    expect(chooseRuntime({ webgpu: false, jspi: false, isolated: true, cores: 0 }).threads).toBe(1);
    expect(chooseRuntime({ webgpu: false, jspi: false, isolated: true, cores: Number.NaN }).threads).toBe(1);
  });
});

describe("normalizeToTensor", () => {
  it("lays the pixels out as NCHW with (value/255 - mean) / std per channel", () => {
    // 2x1 image: (255, 0, 51, a) and (0, 255, 102, a)
    const rgba = new Uint8ClampedArray([255, 0, 51, 9, 0, 255, 102, 9]);
    const t = normalizeToTensor(rgba, 2, 1, [0.5, 0.5, 0.5], [1, 1, 1]);
    expect(t).toHaveLength(6);
    expect(Array.from(t).map((v) => +v.toFixed(3))).toEqual([0.5, -0.5, -0.5, 0.5, -0.3, -0.1]);
  });
  it("applies a per-channel std", () => {
    const t = normalizeToTensor(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
    expect(t[0]).toBeCloseTo((1 - 0.485) / 0.229, 5);
    expect(t[1]).toBeCloseTo((1 - 0.456) / 0.224, 5);
    expect(t[2]).toBeCloseTo((1 - 0.406) / 0.225, 5);
  });
});

describe("maskToBytes", () => {
  it("min-max normalises to 0..255", () => {
    expect(Array.from(maskToBytes(new Float32Array([0.2, 0.6, 1.0]), "min-max"))).toEqual([0, 128, 255]);
  });
  it("a flat output becomes all zeros instead of dividing by zero", () => {
    expect(Array.from(maskToBytes(new Float32Array([0.7, 0.7]), "min-max"))).toEqual([0, 0]);
  });
  it("applies a sigmoid for logits", () => {
    expect(Array.from(maskToBytes(new Float32Array([-20, 0, 20]), "sigmoid"))).toEqual([0, 128, 255]);
  });
  it("NaN and infinities do not leak into the bytes", () => {
    const out = maskToBytes(new Float32Array([Number.NaN, 0, 1, Number.POSITIVE_INFINITY]), "min-max");
    expect(out).toHaveLength(4);
    for (const v of out) expect(Number.isInteger(v) && v >= 0 && v <= 255).toBe(true);
  });
});

describe("tileToTensor and tensorToRgba", () => {
  const w = 6, h = 4;
  const rgba = new Uint8ClampedArray(w * h * 4).map((_, i) => (i * 5) % 256);
  const tile = { x: 2, y: 1, w: 3, h: 2, padL: 1, padT: 1, padR: 1, padB: 1 };

  it("crops the padded region and scales to 0..1 as NCHW RGB", () => {
    const { data, width, height } = tileToTensor(rgba, w, tile);
    expect([width, height]).toEqual([5, 4]);
    expect(data).toHaveLength(3 * 5 * 4);
    const px = (x: number, y: number, c: number) => rgba[((y) * w + x) * 4 + c]! / 255;
    // region starts at (x - padL, y - padT) = (1, 0)
    expect(data[0]).toBeCloseTo(px(1, 0, 0), 6);
    expect(data[5 * 4 + 0]).toBeCloseTo(px(1, 0, 1), 6); // second plane, first pixel
    expect(data[2 * 5 * 4 + 5 * 3 + 4]).toBeCloseTo(px(5, 3, 2), 6); // third plane, last pixel
  });

  it("tensorToRgba clamps to 0..255, rounds and sets alpha 255", () => {
    const out = tensorToRgba(new Float32Array([0, 1.2, -0.3, 0.5, 0.25, 0.75]), 2, 1);
    // planes R = [0, 1.2], G = [-0.3, 0.5], B = [0.25, 0.75]
    expect(Array.from(out)).toEqual([0, 0, 64, 255, 255, 128, 191, 255]);
  });
});
