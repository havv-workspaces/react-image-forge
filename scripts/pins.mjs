// Pinned SHA-256 of release assets, committed in forge.sha256 (sha256sum format).
// Hashes come from the repo, not from the release, so a replaced release cannot
// pass: the release's own SHA256SUMS proves integrity, not authenticity.
import crypto from "node:crypto";

export function parsePins(text) {
  const map = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^([0-9a-fA-F]{64})\s+\*?(\S+)$/.exec(line);
    if (!m) throw new Error(`malformed pin line: ${line.slice(0, 80)}`);
    if (map.has(m[2])) throw new Error(`duplicate pin for ${m[2]}`);
    map.set(m[2], m[1].toLowerCase());
  }
  return map;
}

export function verifyPinned(name, buf, pins) {
  const want = pins.get(name);
  if (!want) throw new Error(`${name} is not pinned in forge.sha256`);
  const got = crypto.createHash("sha256").update(buf).digest("hex");
  if (got !== want) throw new Error(`SHA-256 mismatch for ${name} (pinned ${want.slice(0, 12)}, got ${got.slice(0, 12)})`);
}

// Build the contents of forge.sha256 from a release's SHA256SUMS, keeping only `names`.
// Names must match exactly (a file merely ending with the wanted name is not accepted).
export function buildPinText(sums, names, tag) {
  const lines = [];
  for (const name of names) {
    const hits = sums.split(/\r?\n/).map((l) => /^([0-9a-fA-F]{64})\s+\*?(\S+)$/.exec(l.trim())).filter((m) => m && m[2] === name);
    if (hits.length === 0) throw new Error(`SHA256SUMS does not list ${name}`);
    if (hits.length > 1) throw new Error(`SHA256SUMS lists ${name} more than once (duplicate)`);
    const hit = hits[0];
    lines.push(`${hit[1].toLowerCase()}  ${name}`);
  }
  const text = `# pinned for ${tag}; regenerate with: pnpm forge:fetch --pin\n${lines.join("\n")}\n`;
  parsePins(text);
  return text;
}
