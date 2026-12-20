import type { ProjectMetaStore, ProjectRecord } from "./types";

const DB = "object-capture";
const STORE = "projects";

const wrap = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => ((req.onsuccess = () => resolve(req.result)), (req.onerror = () => reject(req.error ?? new Error("idb_failed")))));

/** Project records in IndexedDB (schema version 1: one store keyed by id). */
export function idbMeta(): ProjectMetaStore {
  let opened: Promise<IDBDatabase> | undefined;
  const db = () =>
    (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
      req.onsuccess = () => {
        const d = req.result;
        d.onversionchange = () => d.close(); // another tab upgrading must not be blocked by this one
        d.onclose = () => (opened = undefined);
        resolve(d);
      };
      req.onerror = () => {
        opened = undefined;
        reject(req.error ?? new Error("idb_failed"));
      };
    }));
  const store = async (mode: IDBTransactionMode) => (await db()).transaction(STORE, mode).objectStore(STORE);
  return {
    async get(id) {
      return (await wrap((await store("readonly")).get(id))) as ProjectRecord | undefined;
    },
    async put(rec) {
      await wrap((await store("readwrite")).put(rec));
    },
    async delete(id) {
      await wrap((await store("readwrite")).delete(id));
    },
    async list() {
      return (await wrap((await store("readonly")).getAll())) as ProjectRecord[];
    },
  };
}
