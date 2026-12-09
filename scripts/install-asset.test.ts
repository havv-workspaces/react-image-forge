import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { installAsset } from "./install-asset.mjs";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "install-asset-"));
  dirs.push(d);
  return d;
};

function harness(opts: { verifyThrows?: boolean; pinThrows?: boolean } = {}) {
  const calls: string[] = [];
  const seenFiles: string[] = [];
  const deps = {
    verifyPinned: () => {
      calls.push("pin");
      if (opts.pinThrows) throw new Error("hash mismatch");
    },
    verifyAttestation: (file: string) => {
      calls.push("attest");
      seenFiles.push(file);
      expect(existsSync(file)).toBe(true);
      if (opts.verifyThrows) throw new Error("no matching attestations");
    },
    reset: () => calls.push("reset"),
    extract: () => calls.push("extract"),
  };
  return { calls, seenFiles, deps };
}

describe("installAsset", () => {
  it("checks the pin, then the attestation, and only then wipes the destination and unpacks", () => {
    const h = harness();
    installAsset({ name: "a.tgz", tgz: Buffer.from("x"), pins: new Map(), dest: "/d", repo: "o/r", provenance: true, tmpBase: tmp(), ...h.deps });
    expect(h.calls).toEqual(["pin", "attest", "reset", "extract"]);
  });

  it("leaves the destination untouched and cleans up when the attestation fails", () => {
    const base = tmp();
    const h = harness({ verifyThrows: true });
    expect(() => installAsset({ name: "a.tgz", tgz: Buffer.from("x"), pins: new Map(), dest: "/d", repo: "o/r", provenance: true, tmpBase: base, ...h.deps })).toThrow(/no matching attestations/);
    expect(h.calls).toEqual(["pin", "attest"]);
    expect(readdirSync(base)).toEqual([]);
  });

  it("does not even look at the attestation when the pinned hash is wrong", () => {
    const h = harness({ pinThrows: true });
    expect(() => installAsset({ name: "a.tgz", tgz: Buffer.from("x"), pins: new Map(), dest: "/d", repo: "o/r", provenance: true, tmpBase: tmp(), ...h.deps })).toThrow(/hash mismatch/);
    expect(h.calls).toEqual(["pin"]);
  });

  it("skips the attestation when not asked for (older releases have none)", () => {
    const h = harness();
    installAsset({ name: "a.tgz", tgz: Buffer.from("x"), pins: new Map(), dest: "/d", repo: "o/r", provenance: false, tmpBase: tmp(), ...h.deps });
    expect(h.calls).toEqual(["pin", "reset", "extract"]);
  });
});
