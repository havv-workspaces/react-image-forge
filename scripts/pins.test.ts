import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { buildPinText, parsePins, verifyPinned } from "./pins.mjs";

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

describe("buildPinText", () => {
  const sums = `${H}  image-forge-wasm-v1.tgz
${"b".repeat(64)}  image-forge-worker-v1.tgz
${"c".repeat(64)}  other.txt
`;
  it("keeps only the wanted assets and round-trips through parsePins", () => {
    const text = buildPinText(sums, ["image-forge-wasm-v1.tgz", "image-forge-worker-v1.tgz"], "v1");
    expect(text.startsWith("# pinned for v1")).toBe(true);
    expect(text).not.toContain("other.txt");
    const m = parsePins(text);
    expect(m.size).toBe(2);
    expect(m.get("image-forge-worker-v1.tgz")).toBe("b".repeat(64));
  });
  it("refuses when an asset is missing from SHA256SUMS", () => {
    expect(() => buildPinText(sums, ["image-forge-wasm-v1.tgz", "missing.tgz"], "v1")).toThrow(/does not list/);
  });
  it("does not match a name that only ends with the wanted one", () => {
    expect(() => buildPinText(`${H}  evil-image-forge-wasm-v1.tgz
`, ["image-forge-wasm-v1.tgz"], "v1")).toThrow(/does not list/);
  });
});

describe("duplicate entries", () => {
  it("parsePins rejects the same asset listed twice (even with the same hash)", () => {
    expect(() => parsePins(`${H}  a.tgz\n${"b".repeat(64)}  a.tgz\n`)).toThrow(/duplicate/);
    expect(() => parsePins(`${H}  a.tgz\n${H}  a.tgz\n`)).toThrow(/duplicate/);
  });
  it("buildPinText rejects an asset listed twice with different hashes", () => {
    const sums = `${H}  a.tgz\n${"b".repeat(64)}  a.tgz\n`;
    expect(() => buildPinText(sums, ["a.tgz"], "v1")).toThrow(/duplicate|more than once/);
  });
});
