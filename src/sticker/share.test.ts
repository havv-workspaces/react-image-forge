import { afterEach, describe, expect, it, vi } from "vitest";
import { canCopyPng, canShareFile, copyPng } from "./share";

afterEach(() => vi.unstubAllGlobals());
const file = new File(["x"], "a.png", { type: "image/png" });

describe("share", () => {
  it("offers nothing where the browser has no clipboard or share sheet", () => {
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("ClipboardItem", undefined);
    expect(canCopyPng()).toBe(false);
    expect(canShareFile(file)).toBe(false);
  });
  it("needs both a clipboard writer and ClipboardItem", () => {
    vi.stubGlobal("navigator", { clipboard: { write: async () => {} } });
    vi.stubGlobal("ClipboardItem", undefined);
    expect(canCopyPng()).toBe(false);
  });
  it("hands the clipboard a promise, inside the click", async () => {
    const written: unknown[] = [];
    vi.stubGlobal("navigator", { clipboard: { write: async (i: unknown[]) => void written.push(...i) } });
    vi.stubGlobal("ClipboardItem", class { constructor(public data: Record<string, unknown>) {} });
    const png = Promise.resolve(new Blob());
    await copyPng(png);
    expect((written[0] as { data: Record<string, unknown> }).data["image/png"]).toBe(png);
  });
  it("asks the browser whether this file can be shared", () => {
    vi.stubGlobal("navigator", { canShare: (d: { files: File[] }) => d.files[0] === file });
    expect(canShareFile(file)).toBe(true);
  });
});
