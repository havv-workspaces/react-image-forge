import { Zip, ZipPassThrough, zip } from "fflate";
import { claimUnique } from "./names";

/** Reject archives larger than this before any allocation (browser Blob/memory limits). */
export const MAX_ZIP_BYTES = 1.5 * 1024 ** 3;

function uniqueEntryNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    return claimUnique(taken, base, ext);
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

/** Classic (non-ZIP64) limit minus headroom for the directory: the streaming writer does not emit ZIP64 records. */
export const MAX_STREAM_ZIP_BYTES = 4 * 1024 ** 3 - 64 * 1024 ** 2;

/** The part of `FileSystemFileHandle` the writer uses (lets tests pass a fake). */
export interface SaveHandle {
  createWritable(): Promise<{ write(chunk: Uint8Array): Promise<void>; close(): Promise<void>; abort(reason?: unknown): Promise<void> }>;
}

/** Entries a classic ZIP directory can count (the streaming writer emits no ZIP64 records). */
export const MAX_STREAM_ZIP_ENTRIES = 65_535;

/** Throws `zip_too_large` when the streaming writer cannot represent the archive. Call it before the save dialog. */
export function checkStreamable(files: { bytes: Uint8Array }[]): void {
  if (files.length > MAX_STREAM_ZIP_ENTRIES) throw new Error("zip_too_large");
  let total = 0;
  for (const f of files) total += f.bytes.byteLength;
  if (total > MAX_STREAM_ZIP_BYTES) throw new Error("zip_too_large");
}

/**
 * Streams the files, stored without compression, into a file chosen by the user (File System Access API): only
 * one entry's bytes move at a time and no archive-sized buffer is built. On any failure or cancellation the
 * partial file is aborted (never closed) and the error is rethrown.
 */
export async function zipToFile(files: { name: string; bytes: Uint8Array }[], handle: SaveHandle, signal?: AbortSignal): Promise<void> {
  checkStreamable(files);

  const names = uniqueEntryNames(files.map((f) => f.name));
  const writable = await handle.createWritable();
  let pending: Promise<void> = Promise.resolve();
  let failure: unknown;
  const z = new Zip((err, chunk) => {
    if (err) {
      failure ??= err;
      return;
    }
    // writes stay in order: each one waits for the previous
    pending = pending.then(() => writable.write(chunk));
    pending.catch(() => {}); // surfaced by the awaits below, not as an unhandled rejection
  });
  try {
    for (let i = 0; i < files.length; i++) {
      if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
      const entry = new ZipPassThrough(names[i]!);
      z.add(entry);
      entry.push(files[i]!.bytes, true);
      await pending; // backpressure: finish writing this entry before touching the next
      if (failure) throw failure;
    }
    z.end();
    await pending;
    if (failure) throw failure;
    await writable.close();
  } catch (e) {
    await writable.abort(e).catch(() => {});
    throw e;
  }
}

/** True where the File System Access save picker exists (Chromium); elsewhere the in-memory ZIP is used. */
export function canStreamZip(w: object = window): boolean {
  return "showSaveFilePicker" in w;
}

/** Opens the save dialog. Rejects with an `AbortError` DOMException when the user cancels. */
export function pickZipHandle(w: { showSaveFilePicker: (o: unknown) => Promise<SaveHandle> } = window as never): Promise<SaveHandle> {
  return w.showSaveFilePicker({ suggestedName: "image-forge.zip", types: [{ description: "ZIP archive", accept: { "application/zip": [".zip"] } }] });
}
