import { afterEach, describe, expect, it, vi } from "vitest";
import { detectLang, LANG_KEY } from "./i18n";

function stubBrowser(language: string, stored?: string) {
  vi.stubGlobal("navigator", { language });
  vi.stubGlobal("localStorage", { getItem: (k: string) => (k === LANG_KEY ? (stored ?? null) : null), setItem: () => {} });
}

afterEach(() => vi.unstubAllGlobals());

describe("detectLang", () => {
  it("defaults to English whatever the browser language is", () => {
    stubBrowser("vi-VN");
    expect(detectLang()).toBe("en");
  });
  it("honours a stored choice", () => {
    stubBrowser("en-US", "vi");
    expect(detectLang()).toBe("vi");
  });
});
