import { describe, expect, it } from "vitest";
import { MODES, modeFromKey, isAiMode } from "./mode";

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
