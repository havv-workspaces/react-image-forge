// The job engine's stores on top of the project storage layer (storage/): same file store (OPFS in the browser), so
// checkpoints live under object-capture/jobs/<jobId>/ next to the saved projects, with the same safe-path rule.
// No second storage stack: the job record is one small JSON file beside its step blobs.
import { safePath } from "../storage/projects";
import type { BlobStore } from "../storage/types";
import type { CheckpointStore, JobRecord, MetaStore } from "./engine";

const ROOT = "jobs";
const dir = (jobId: string) => safePath(`${ROOT}/${jobId}`);
const stepFile = (jobId: string, stepId: string) => {
  if (stepId.includes("/")) throw new Error("bad_path");
  return safePath(`${dir(jobId)}/s-${stepId}`);
};

export function blobCheckpointStore(blobs: BlobStore): CheckpointStore {
  return {
    async put(jobId, stepId, data) {
      await blobs.write(stepFile(jobId, stepId), data);
    },
    async get(jobId, stepId) {
      const b = await blobs.read(stepFile(jobId, stepId));
      return b && new Uint8Array(await b.arrayBuffer());
    },
  };
}

export function blobMetaStore(blobs: BlobStore): MetaStore {
  const load = async (id: string): Promise<JobRecord | undefined> => {
    const b = await blobs.read(`${dir(id)}/job.json`);
    if (!b) return undefined;
    try {
      const rec = JSON.parse(await b.text()) as JobRecord;
      return rec && typeof rec === "object" && rec.id === id ? rec : undefined;
    } catch {
      return undefined; // a half-written record counts as no record: the job just runs again
    }
  };
  return {
    load,
    async save(rec) {
      await blobs.write(`${dir(rec.id)}/job.json`, new TextEncoder().encode(JSON.stringify(rec)));
    },
    async list() {
      const out: JobRecord[] = [];
      for (const id of await blobs.listDirs(ROOT)) {
        const r = await load(id).catch(() => undefined);
        if (r) out.push(r);
      }
      return out;
    },
  };
}

/** Deletes a job's record and every checkpoint. */
export function removeJobFiles(blobs: BlobStore, jobId: string): Promise<void> {
  return blobs.removeTree(dir(jobId));
}
