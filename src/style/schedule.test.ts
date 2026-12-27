import { describe, expect, it } from "vitest";
import { plan, type Wanted } from "./schedule";

const wanted = (style: Wanted["style"], key: string | null, model?: string): Wanted => ({ style, key, model });
const pen = wanted("pen", "line-pen", "line-pen");
const oil = wanted("oil", null);
const colour = wanted("colour", "ddcolor-tiny", "ddcolor-tiny");
const none = { saved: new Set<string>(), agreed: new Set<string>(), kept: () => false, download: false };

describe("plan", () => {
  it("runs a code look or a saved model at once", () => {
    expect(plan(oil, null, none)).toBe("run");
    expect(plan(pen, null, { ...none, saved: new Set(["line-pen"]) })).toBe("run");
  });
  it("waits for the user before a download, also when another run is under way", () => {
    expect(plan(colour, null, none)).toBe("wait");
    expect(plan(colour, oil, none)).toBe("wait");
    expect(plan(colour, null, { ...none, download: true })).toBe("run");
  });
  it("remembers the agreement, and counts the model being fetched as agreed", () => {
    expect(plan(pen, null, { ...none, agreed: new Set(["line-pen"]) })).toBe("run");
    expect(plan(wanted("cartoon", "line-pen", "line-pen"), pen, none)).toBe("run");
  });
  it("queues behind the same model or the same code look, and replaces anything else", () => {
    expect(plan(oil, oil, none)).toBe("run");
    expect(plan(oil, colour, none)).toBe("restart");
    expect(plan(oil, pen, none)).toBe("restart");
    const wave = wanted("painter", "painter|wave", "painter");
    // the same model with other inputs: never drop a download or a loaded model for it
    expect(plan(wave, wanted("painter", "painter|starry", "painter"), none)).toBe("run");
  });
});
