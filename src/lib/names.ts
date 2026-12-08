/**
 * Output file naming for downloads and ZIP entries.
 *
 * Names are sanitised so they are safe on Windows, macOS and Linux and cannot
 * escape the extraction directory:
 * - directory components (`/` and `\`) are dropped (`../../evil.png` -> `evil`);
 * - control characters and `<>:"|?*` are removed;
 * - trailing dots/spaces are trimmed; a dotfile keeps ONE leading dot
 *   (`.hidden.png` -> `.hidden.jpg`); an empty or dot-only base becomes `image`;
 * - the base is capped at 120 UTF-16 code units without splitting a surrogate pair;
 * - Windows reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9, also with
 *   further extensions) get a ` (file)` suffix: `CON.png` -> `CON (file).webp`;
 * - collisions are compared case-insensitively and numbered ` (2)`, ` (3)`...
 */

const MAX_BASE = 120;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f<>:"|?*]/g;

function capBase(s: string): string {
  if (s.length <= MAX_BASE) return s;
  let out = s.slice(0, MAX_BASE);
  const last = out.charCodeAt(out.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  return out;
}

function cleanBase(raw: string): string {
  let base = raw.replace(/^\s+/, "").replace(/^\.+/, ".");
  base = capBase(base).replace(/[. ]+$/, "");
  if (base === "" || base === ".") return "image";
  const firstSegment = base.startsWith(".") ? "" : base.split(".")[0]!;
  if (RESERVED.test(firstSegment)) base = `${firstSegment} (file)${base.slice(firstSegment.length)}`;
  return base;
}

export function outputName(inputName: string, extension: string, taken: Set<string>): string {
  const afterDirs = inputName.slice(Math.max(inputName.lastIndexOf("/"), inputName.lastIndexOf("\\")) + 1);
  const full = afterDirs.replace(FORBIDDEN, "").trim();
  const dot = full.lastIndexOf(".");
  const rawBase = dot > 0 ? full.slice(0, dot) : full;
  const base = cleanBase(rawBase);
  const ext = extension.replace(/[^A-Za-z0-9]/g, "");
  const suffix = ext ? `.${ext}` : "";

  let candidate = `${base}${suffix}`;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${base} (${n})${suffix}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}
