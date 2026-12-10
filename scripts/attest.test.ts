import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { attestArgs, verifyAttestation } from "./attest.mjs";

const REPO = "havv-workspaces/rust-image-forge";

describe("attestArgs", () => {
  it("verifies the file against the repo and its release workflow", () => {
    expect(attestArgs("/tmp/a.tgz", REPO)).toEqual([
      "attestation",
      "verify",
      "/tmp/a.tgz",
      "--repo",
      REPO,
      "--signer-workflow",
      `${REPO}/.github/workflows/release.yml`,
      "--source-ref",
      "refs/heads/main",
      "--deny-self-hosted-runners",
    ]);
  });
});

describe("verifyAttestation", () => {
  it("passes the gh arguments through and accepts a zero exit", () => {
    const calls: unknown[][] = [];
    verifyAttestation("/tmp/a.tgz", { repo: REPO, run: (...a: unknown[]) => (calls.push(a), { status: 0, stdout: "", stderr: "" }) });
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe("gh");
    expect(calls[0]![1]).toEqual(attestArgs("/tmp/a.tgz", REPO));
  });

  it("throws, naming the file and the reason, when verification fails", () => {
    const run = () => ({ status: 1, stdout: "", stderr: "no matching attestations" });
    expect(() => verifyAttestation("/tmp/a.tgz", { repo: REPO, run })).toThrow(/a\.tgz.*no matching attestations/s);
  });

  it("turns a timeout and an output overflow into plain messages", () => {
    const timeout = () => ({ status: null, stdout: "", stderr: "", error: Object.assign(new Error("spawnSync gh ETIMEDOUT"), { code: "ETIMEDOUT" }) });
    expect(() => verifyAttestation("/tmp/a.tgz", { repo: REPO, run: timeout })).toThrow(/did not answer in time/);
    const overflow = () => ({ status: null, stdout: "", stderr: "", error: Object.assign(new Error("ENOBUFS"), { code: "ENOBUFS" }) });
    expect(() => verifyAttestation("/tmp/a.tgz", { repo: REPO, run: overflow })).toThrow(/too much output/);
  });

  it("explains a missing gh CLI instead of a bare ENOENT", () => {
    const run = () => ({ status: null, stdout: "", stderr: "", error: Object.assign(new Error("spawn gh ENOENT"), { code: "ENOENT" }) });
    expect(() => verifyAttestation("/tmp/a.tgz", { repo: REPO, run })).toThrow(/GitHub CLI/);
  });
});
