import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { BACKGROUND_MODEL, UPSCALE_MODEL } from "./models";

const lock = JSON.parse(fs.readFileSync("models.lock", "utf8")) as { models: { id: string; input: { w: number | string; mean: number[]; std: number[] }; output: { scale?: number; post?: string } }[] };
const byId = (id: string) => lock.models.find((m) => m.id === id)!;

describe("models.ts matches models.lock", () => {
  it("background removal", () => {
    const m = byId(BACKGROUND_MODEL.id);
    expect(m.input.w).toBe(BACKGROUND_MODEL.size);
    expect(m.input.mean).toEqual(BACKGROUND_MODEL.mean);
    expect(m.input.std).toEqual(BACKGROUND_MODEL.std);
    expect(m.output.post).toBe(BACKGROUND_MODEL.post);
  });
  it("upscale", () => {
    expect(byId(UPSCALE_MODEL.id).output.scale).toBe(UPSCALE_MODEL.scale);
  });
});
