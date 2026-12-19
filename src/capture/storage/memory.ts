import type { BlobStore, ProjectMetaStore, ProjectRecord } from "./types";

/** In-memory stores: what the tests use, and the shape the browser ones must have. */
export function memoryBlobs(): BlobStore & { paths(): Set<string>; failOn(part: string | null): void } {
  const files = new Map<string, Blob>();
  let fail: string | null = null;
  const check = (path: string) => {
    if (fail !== null && path.includes(fail)) throw new Error("disk_failure");
  };
  return {
    async write(path, data) {
      check(path);
      files.set(path, data instanceof Blob ? data : new Blob([data as BlobPart]));
    },
    async read(path) {
      return files.get(path);
    },
    async removeTree(path) {
      check(path);
      for (const p of [...files.keys()]) if (p === path || p.startsWith(`${path}/`)) files.delete(p);
    },
    async listDirs(path) {
      const out = new Set<string>();
      for (const p of files.keys()) if (p.startsWith(`${path}/`)) out.add(p.slice(path.length + 1).split("/")[0]!);
      return [...out];
    },
    paths: () => new Set(files.keys()),
    failOn: (part) => {
      fail = part;
    },
  };
}

export function memoryMeta(): ProjectMetaStore {
  const rows = new Map<string, ProjectRecord>();
  return {
    async get(id) {
      const r = rows.get(id);
      return r && structuredClone(r);
    },
    async put(rec) {
      rows.set(rec.id, structuredClone(rec));
    },
    async delete(id) {
      rows.delete(id);
    },
    async list() {
      return [...rows.values()].map((r) => structuredClone(r));
    },
  };
}
