import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { parsePins, verifyPinned } from "./pins.mjs";

const H = "a".repeat(64);
const buf = Buffer.from("hello");
const HELLO = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

describe("parsePins", () => {
  it("reads sha256sum-style lines, ignores comments and blanks", () => {
    const m = parsePins(`# pinned\n\n${H}  image-forge-wasm-v1.tgz\n${H.toUpperCase()} *b.tgz\n`);
    expect(m.get("image-forge-wasm-v1.tgz")).toBe(H);
    expect(m.get("b.tgz")).toBe(H);
  });
  it("rejects malformed lines", () => {
    expect(() => parsePins("nothex  a.tgz")).toThrow(/malformed/);
  });
});

describe("verifyPinned", () => {
  it("accepts a matching hash", () => {
    expect(() => verifyPinned("a.tgz", buf, new Map([["a.tgz", HELLO]]))).not.toThrow();
  });
  it("rejects a mismatch", () => {
    expect(() => verifyPinned("a.tgz", buf, new Map([["a.tgz", H]]))).toThrow(/mismatch/);
  });
  it("rejects an asset that is not pinned", () => {
    expect(() => verifyPinned("a.tgz", buf, new Map())).toThrow(/not pinned/);
  });
});
