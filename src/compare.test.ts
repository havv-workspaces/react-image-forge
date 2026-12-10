import { describe, expect, it } from "vitest";
import { comparable } from "./compare";
import type { Row } from "./state";

const done = (src: string | undefined, target: string, ok = true): Row =>
  ({
    id: "r1",
    file: new File([new Uint8Array(4)], "a"),
    src,
    target,
    status: ok ? "done" : "error",
    result: ok ? { ok: true, bytes: new ArrayBuffer(4), mime: "image/png", extension: "png" } : { ok: false, code: "corrupt" },
  }) as Row;

describe("comparable", () => {
  it("needs a finished conversion whose input and output both show in an <img>", () => {
    expect(comparable(done("jpeg", "webp"))).toBe(true);
    expect(comparable(done("avif", "png"))).toBe(true);
    expect(comparable(done("png", "avif"))).toBe(true);
  });
  it("is off for formats browsers cannot display and for SVG input", () => {
    expect(comparable(done("png", "tiff"))).toBe(false);
    expect(comparable(done("tga", "png"))).toBe(false);
    expect(comparable(done("svg", "png"))).toBe(false);
    expect(comparable(done(undefined, "png"))).toBe(false);
  });
  it("is off while queued, working or failed", () => {
    expect(comparable(done("png", "jpeg", false))).toBe(false);
    expect(comparable({ ...done("png", "jpeg"), status: "working" })).toBe(false);
  });
});
