import type { BlobStore } from "../storage/types";
import { autoCleanupOptions } from "../splat/cleanup";
import { readSplatPly } from "../splat/ply";
import { runJob } from "./engine";
import { blobCheckpointStore, blobMetaStore, removeJobFiles } from "./stores";
import { splatCleanupJob } from "./splatCleanupJob";

/** Cleans a splat .ply through the job engine, with its checkpoints in `blobs`; the job's files are removed afterwards. */
export async function cleanSplatFile(ply: Uint8Array, blobs: BlobStore, signal?: AbortSignal): Promise<Uint8Array> {
  const id = `clean-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const store = blobCheckpointStore(blobs);
  const meta = blobMetaStore(blobs);
  try {
    const options = autoCleanupOptions(readSplatPly(ply));
    const rec = await runJob(splatCleanupJob(id, ply, options), { store, meta, signal });
    if (rec.state === "cancelled") throw new Error("cancelled");
    if (rec.state !== "succeeded") throw new Error(rec.error ?? "internal");
    return (await store.get(id, "clean"))!;
  } finally {
    await removeJobFiles(blobs, id).catch(() => undefined);
  }
}
