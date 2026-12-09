import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { checkHead, ensureLink, parseLock } from "./link-shared.mjs";

const SHA = "a".repeat(40);
const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "link-shared-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("parseLock", () => {
  it("returns the pinned sha", () => {
    expect(parseLock(`{ "react-shared": "${SHA}" }`, "react-shared")).toBe(SHA);
  });
  it("rejects a missing key and a non 40-hex value", () => {
    expect(() => parseLock("{}", "react-shared")).toThrow(/react-shared/);
    expect(() => parseLock('{ "react-shared": "main" }', "react-shared")).toThrow(/40/);
    expect(() => parseLock('{ "react-shared": "' + "A".repeat(40) + '" }', "react-shared")).toThrow(/40/);
    expect(() => parseLock("not json", "react-shared")).toThrow(/JSON/);
  });
});

describe("checkHead", () => {
  it("is silent when the checkout is at the pinned sha", () => {
    expect(checkHead(SHA, SHA, "react-shared")).toBeNull();
  });
  it("names both shas on a mismatch", () => {
    const msg = checkHead("b".repeat(40), SHA, "react-shared");
    expect(msg).toContain("bbbbbbb");
    expect(msg).toContain("aaaaaaa");
    expect(msg).toContain("react-shared");
  });
});

describe("ensureLink", () => {
  it("creates a junction/symlink to the target and is idempotent", () => {
    const root = tmp();
    const target = join(root, "shared");
    mkdirSync(target);
    writeFileSync(join(target, "marker.txt"), "x");
    const link = join(root, "vendor", "shared-link");
    expect(ensureLink({ link, target })).toBe("created");
    expect(readFileSync(join(link, "marker.txt"), "utf8")).toBe("x");
    expect(realpathSync(link)).toBe(realpathSync(target));
    expect(ensureLink({ link, target })).toBe("exists");
  });
  it("relinks to a new target and never touches the old target's files", () => {
    const root = tmp();
    const oldT = join(root, "old");
    const newT = join(root, "new");
    mkdirSync(oldT);
    mkdirSync(newT);
    writeFileSync(join(oldT, "keep.txt"), "old");
    const link = join(root, "vendor", "shared");
    ensureLink({ link, target: oldT });
    expect(ensureLink({ link, target: newT })).toBe("created");
    expect(realpathSync(link)).toBe(realpathSync(newT));
    expect(readFileSync(join(oldT, "keep.txt"), "utf8")).toBe("old");
  });
  it("reports a missing target (not a raw ENOENT) when the old link dangles", () => {
    const root = tmp();
    const oldT = join(root, "old");
    mkdirSync(oldT);
    const link = join(root, "vendor", "shared");
    ensureLink({ link, target: oldT });
    rmSync(oldT, { recursive: true });
    expect(() => ensureLink({ link, target: join(root, "gone") })).toThrow(/checkout missing/);
  });
  it("leaves a real directory alone (CI checkout)", () => {
    const root = tmp();
    const target = join(root, "shared");
    mkdirSync(target);
    const link = join(root, "vendor", "shared");
    mkdirSync(link, { recursive: true });
    expect(ensureLink({ link, target })).toBe("real-dir");
  });
  it("fails when there is neither a target nor an existing directory", () => {
    const root = tmp();
    expect(() => ensureLink({ link: join(root, "v", "s"), target: join(root, "missing") })).toThrow(/missing/);
  });
});
