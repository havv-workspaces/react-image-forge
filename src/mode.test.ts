import { describe, expect, it } from "vitest";
import { MODES, modeFromKey, isAiMode, modesFor } from "./mode";

describe("modes", () => {
  it("are Convert, Edit, Remove background and Upscale in that order", () => {
    expect(MODES).toEqual(["convert", "edit", "removeBg", "upscale"]);
  });
  it("only the last two are AI modes", () => {
    expect(MODES.map(isAiMode)).toEqual([false, false, true, true]);
  });
});

describe("modeFromKey", () => {
  it("moves with the arrow keys and wraps around", () => {
    expect(modeFromKey("convert", "ArrowRight")).toBe("edit");
    expect(modeFromKey("upscale", "ArrowRight")).toBe("convert");
    expect(modeFromKey("convert", "ArrowLeft")).toBe("upscale");
    expect(modeFromKey("edit", "ArrowLeft")).toBe("convert");
  });
  it("jumps with Home and End and ignores other keys", () => {
    expect(modeFromKey("edit", "Home")).toBe("convert");
    expect(modeFromKey("edit", "End")).toBe("upscale");
    expect(modeFromKey("edit", "Enter")).toBe("edit");
  });
});

describe("3D capture mode", () => {
  it("is hidden unless enabled, so the converter's tabs stay exactly as they are", () => {
    expect(modesFor(false)).toEqual(MODES);
  });
  it("comes last when enabled and is not an AI mode", () => {
    expect(modesFor(true)).toEqual(["convert", "edit", "removeBg", "upscale", "capture"]);
    expect(isAiMode("capture")).toBe(false);
  });
  it("is reached with the arrow keys and wraps around when enabled", () => {
    const modes = modesFor(true);
    expect(modeFromKey("upscale", "ArrowRight", modes)).toBe("capture");
    expect(modeFromKey("capture", "ArrowRight", modes)).toBe("convert");
    expect(modeFromKey("convert", "ArrowLeft", modes)).toBe("capture");
    expect(modeFromKey("edit", "End", modes)).toBe("capture");
  });
  it("keeps wrapping inside the four converter modes when disabled", () => {
    expect(modeFromKey("upscale", "ArrowRight")).toBe("convert");
  });
});
