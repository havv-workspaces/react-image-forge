import { describe, expect, it } from "vitest";
import { choosePath } from "./route";

const o = (target: string, quality: number) => ({ target, quality });

describe("choosePath", () => {
  it.each([
    ["avif", o("png", 80), true, "browser_decode"],
    ["avif", o("webp", 80), true, "browser_decode"],
    ["jpeg", o("webp", 80), true, "webp_lossy"],
    ["jpeg", o("webp", 80), false, "wasm"],
    ["jpeg", o("webp", 100), true, "wasm"],
    ["png", o("jpeg", 80), true, "wasm"],
  ] as const)("%s -> %j supported=%s => %s", (src, opts, supported, expected) => {
    expect(choosePath(src, opts, supported)).toBe(expected);
  });
});
