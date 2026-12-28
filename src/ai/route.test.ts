import { describe, expect, it } from "vitest";
import { pickCache, runsOnCpu } from "./route";

describe("runsOnCpu", () => {
  it("is true for colourising, both when it runs and when it is downloaded", () => {
    expect(runsOnCpu("style", { model: "colour" })).toBe(true);
    expect(runsOnCpu("prefetch", { model: "ddcolor-tiny" })).toBe(true);
    for (const [op, payload] of [["style", { model: "linePen" }], ["prefetch", { model: "lama" }], ["inpaint", { model: "colour" }], ["upscale", undefined]] as const) expect(runsOnCpu(op, payload)).toBe(false);
  });
});

describe("pickCache", () => {
  it("frees the other side's sessions first, so two large models never sit in memory together", async () => {
    const released: string[] = [];
    const main = { dispose: async () => void released.push("main") };
    const cpu = { dispose: async () => void released.push("cpu") };
    expect(await pickCache(true, main, cpu)).toBe(cpu);
    expect(await pickCache(false, main, cpu)).toBe(main);
    expect(released).toEqual(["main", "cpu"]);
  });
});
