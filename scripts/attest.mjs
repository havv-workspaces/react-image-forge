// Build provenance check for the tarballs of rust-image-forge releases (created by actions/attest-build-provenance
// in that repo's release workflow). The SHA-256 pins in forge.sha256 say WHICH bytes are trusted; this says that
// those bytes were built by the release workflow of the right repository.
import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Arguments of `gh attestation verify` for one downloaded file: built by the release workflow of the repo, from
 * its main branch (the release workflow only runs there; the tag is created after the attestation, so the tag
 * itself cannot be checked), on a GitHub-hosted runner. `gh` needs a token (GH_TOKEN) and network access.
 */
export function attestArgs(file, repo) {
  return [
    "attestation",
    "verify",
    file,
    "--repo",
    repo,
    "--signer-workflow",
    `${repo}/.github/workflows/release.yml`,
    "--source-ref",
    "refs/heads/main",
    "--deny-self-hosted-runners",
  ];
}

const GH_TIMEOUT_MS = 120_000;

function defaultRun(cmd, args) {
  return spawnSync(cmd, args, { encoding: "utf8", timeout: GH_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
}

/** Throws unless `gh attestation verify` accepts `file`. `run` is injectable for tests. */
export function verifyAttestation(file, { repo, run = defaultRun }) {
  const res = run("gh", attestArgs(file, repo));
  if (res.error) {
    if (res.error.code === "ENOENT") throw new Error("the GitHub CLI (`gh`) is needed to verify build attestations but was not found");
    if (res.error.code === "ETIMEDOUT") throw new Error("the GitHub CLI did not answer in time while verifying the build attestation");
    if (res.error.code === "ENOBUFS") throw new Error("the GitHub CLI printed too much output while verifying the build attestation");
    throw res.error;
  }
  if (res.status !== 0) {
    const why = (res.stderr || res.stdout || "no output").trim();
    throw new Error(`attestation verification failed for ${path.basename(file)}: ${why}`);
  }
}
