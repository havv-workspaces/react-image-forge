import { zip } from "fflate";

/** Reject archives larger than this before any allocation (browser Blob/memory limits). */
export const MAX_ZIP_BYTES = 1.5 * 1024 ** 3;

function uniqueEntryNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${base} (${n})${ext}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  });
}

/** Stores the files uncompressed (images are already compressed) in a ZIP Blob. */
export async function zipFiles(files: { name: string; bytes: Uint8Array }[]): Promise<Blob> {
  let total = 0;
  for (const f of files) total += f.bytes.byteLength;
  if (total > MAX_ZIP_BYTES) throw new Error("zip_too_large");

  const names = uniqueEntryNames(files.map((f) => f.name));
  const data: Record<string, Uint8Array> = {};
  files.forEach((f, i) => {
    data[names[i]!] = f.bytes;
  });

  const out = await new Promise<Uint8Array>((resolve, reject) => {
    zip(data, { level: 0 }, (err, result) => (err ? reject(err) : resolve(result)));
  });
  return new Blob([out as BlobPart], { type: "application/zip" });
}
