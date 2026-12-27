import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { BACKGROUND_MODELS, cleanFeather, INPAINT_MODEL, isKnownModelId, UPSCALE_MODEL, STYLE_MODELS } from "./models";

const lock = JSON.parse(fs.readFileSync("models.lock", "utf8")) as { models: { id: string; bytes: number; license: { spdx: string }; input: { w: number | string; mean: number[]; std: number[] }; output: { scale?: number; post?: string } }[] };
const byId = (id: string) => lock.models.find((m) => m.id === id)!;

describe("models.ts matches models.lock", () => {
  for (const [name, spec] of Object.entries(BACKGROUND_MODELS)) {
    it(`background removal (${name})`, () => {
      const m = byId(spec.id);
      expect(m.bytes).toBe(spec.bytes);
      expect(m.license.spdx).toBe(spec.license);
      expect(m.input.w).toBe(spec.size);
      expect(m.input.mean).toEqual(spec.mean);
      expect(m.input.std).toEqual(spec.std);
      expect(m.output.post).toBe(spec.post);
    });
  }
  it("upscale", () => {
    const m = byId(UPSCALE_MODEL.id);
    expect(m.output.scale).toBe(UPSCALE_MODEL.scale);
    expect(m.bytes).toBe(UPSCALE_MODEL.bytes);
    expect(m.license.spdx).toBe(UPSCALE_MODEL.license);
  });
});

describe("object removal matches models.lock", () => {
  it("size, licence and input", () => {
    const m = byId(INPAINT_MODEL.id);
    expect(m.bytes).toBe(INPAINT_MODEL.bytes);
    expect(m.license.spdx).toBe(INPAINT_MODEL.license);
    expect(m.input.w).toBe(INPAINT_MODEL.size);
    expect(isKnownModelId(INPAINT_MODEL.id)).toBe(true);
  });
});

describe("worker payload helpers", () => {
  it("isKnownModelId is strict: a prefetch of an unknown id must not start a 170 MB download", () => {
    expect(isKnownModelId("u2netp")).toBe(true);
    for (const bad of [undefined, "", "isnet", 3, null]) expect(isKnownModelId(bad)).toBe(false);
  });
  it("cleanFeather keeps an integer from 0 to 32 and otherwise uses the default 2", () => {
    expect([0, 5, 32].map(cleanFeather)).toEqual([0, 5, 32]);
    for (const bad of [-1, 33, 2147483647, 1.5, Number.NaN, "3", undefined, null]) expect(cleanFeather(bad)).toBe(2);
  });
});

describe("style models match models.lock", () => {
  for (const [name, spec] of Object.entries(STYLE_MODELS)) {
    it(name, () => {
      const m = byId(spec.id);
      expect(m.bytes).toBe(spec.bytes);
      expect(m.license.spdx).toBe(spec.license);
      expect(isKnownModelId(spec.id)).toBe(true);
    });
  }
  it("has the six the tab needs", () => {
    expect(Object.keys(STYLE_MODELS)).toEqual(["linePen", "lineSketch", "lineContour", "portrait", "painter", "colour"]);
  });
});
