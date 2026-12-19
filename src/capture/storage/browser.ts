import { createRepo, type ProjectRepo } from "./projects";
import { idbMeta } from "./idb";
import { opfsBlobs } from "./opfs";

/** Saving needs IndexedDB and OPFS with writable files (not in every browser or private window). */
export function storageSupported(): boolean {
  return typeof indexedDB !== "undefined" && typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function" && typeof FileSystemFileHandle !== "undefined" && "createWritable" in FileSystemFileHandle.prototype;
}

const listeners = new Set<() => void>();
let version = 0;
/** For `useSyncExternalStore`: changes whenever any project was saved, changed or deleted (in any tab of this page's life). */
export const projectsStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  snapshot: () => version,
};

let repo: ProjectRepo | null | undefined;
/** The saved-projects repository of this browser, or null where saving is not possible. Made on first use. */
export function browserRepo(): ProjectRepo | null {
  if (repo !== undefined) return repo;
  if (!storageSupported()) return (repo = null);
  repo = createRepo({
    blobs: opfsBlobs(),
    meta: idbMeta(),
    estimate: async () => {
      const e = await navigator.storage.estimate().catch(() => undefined);
      return e?.quota !== undefined ? { quota: e.quota, usage: e.usage ?? 0 } : undefined;
    },
    lock: (fn) => (navigator.locks ? navigator.locks.request("oc-projects", fn) : fn()),
    persist: () => void navigator.storage.persist?.().catch(() => undefined),
    onChange: () => {
      version++;
      for (const l of listeners) l();
    },
  });
  // housekeeping once per page: finish deletes a closed tab left half done, drop folders without a record
  void repo.finishDeletes().then(() => repo!.sweepOrphans()).catch(() => undefined);
  return repo;
}
