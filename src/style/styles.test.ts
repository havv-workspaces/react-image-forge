import { describe, expect, it } from "vitest";
import { STYLE_MODELS } from "../ai/models";
import { DEFAULT_OPTIONS, longestSide, signature, STYLES } from "./styles";

describe("styles", () => {
  it("are the ten chosen, in order", () => {
    expect(STYLES.map((s) => s.id)).toEqual(["pen", "sketch", "cartoon", "comic", "portrait", "oil", "watercolour", "pixel", "painter", "colour"]);
  });
  it("use only pinned models, and the code looks use none", () => {
    for (const s of STYLES) if (s.model) expect(STYLE_MODELS[s.model]).toBeDefined();
    expect(STYLES.filter((s) => !s.model).map((s) => s.id)).toEqual(["oil", "watercolour", "pixel"]);
  });
  it("limit the result's longest side", () => {
    expect(longestSide("painter")).toBe(1024);
    expect(longestSide("oil")).toBe(1600);
    expect(longestSide("colour")).toBe(Infinity);
  });
  it("ignore the strength in the signature, so moving it runs nothing", () => {
    expect(signature("oil", { ...DEFAULT_OPTIONS, strength: 0.2 })).toBe(signature("oil", DEFAULT_OPTIONS));
    expect(signature("oil", { ...DEFAULT_OPTIONS, brush: 6 })).not.toBe(signature("oil", DEFAULT_OPTIONS));
    expect(signature("painter", { ...DEFAULT_OPTIONS, painting: "wave" })).not.toBe(signature("painter", DEFAULT_OPTIONS));
    expect(signature("portrait", { ...DEFAULT_OPTIONS, frame: { x: 1, y: 2, side: 90 } })).not.toBe(signature("portrait", DEFAULT_OPTIONS));
    // a control of another style changes nothing
    expect(signature("oil", { ...DEFAULT_OPTIONS, painting: "klimt" })).toBe(signature("oil", DEFAULT_OPTIONS));
  });
});
