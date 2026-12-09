// One release tarball: pinned hash first, then (optionally) the build attestation, and only after both pass is the
// destination wiped and the archive unpacked. Dependencies are injected so the order can be tested.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function installAsset({ name, tgz, pins, dest, repo, provenance, verifyPinned, verifyAttestation, reset, extract, tmpBase = os.tmpdir() }) {
  verifyPinned(name, tgz, pins);
  if (provenance) {
    // gh verifies a file on disk; the copy is removed again whatever the outcome.
    const tmp = fs.mkdtempSync(path.join(tmpBase, "forge-attest-"));
    try {
      const file = path.join(tmp, name);
      fs.writeFileSync(file, tgz);
      verifyAttestation(file, { repo });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  reset(dest);
  extract(tgz, dest);
}
