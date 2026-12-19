import { safePath } from "./projects";
import type { BlobStore } from "./types";

const ROOT = "object-capture";
const isNotFound = (e: unknown) => e instanceof DOMException && (e.name === "NotFoundError" || e.name === "TypeMismatchError");

/** Files in the browser's private file system (OPFS), under one folder. */
export function opfsBlobs(): BlobStore {
  const root = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create: true });
  async function dirAt(segments: string[], create: boolean): Promise<FileSystemDirectoryHandle | undefined> {
    let dir = await root();
    for (const s of segments) {
      try {
        dir = await dir.getDirectoryHandle(s, { create });
      } catch (e) {
        if (!create && isNotFound(e)) return undefined;
        throw e;
      }
    }
    return dir;
  }
  return {
    async write(path, data) {
      const parts = safePath(path).split("/");
      const name = parts.pop()!;
      const dir = (await dirAt(parts, true))!;
      const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
      try {
        await writable.write(data instanceof Blob ? data : (data as unknown as BufferSource));
        await writable.close();
      } catch (e) {
        await writable.abort().catch(() => undefined);
        throw e;
      }
    },
    async read(path) {
      const parts = safePath(path).split("/");
      const name = parts.pop()!;
      const dir = await dirAt(parts, false);
      if (!dir) return undefined;
      try {
        return await (await dir.getFileHandle(name)).getFile();
      } catch (e) {
        if (isNotFound(e)) return undefined;
        throw e;
      }
    },
    async removeTree(path) {
      const parts = safePath(path).split("/");
      const name = parts.pop()!;
      const dir = await dirAt(parts, false);
      if (!dir) return;
      try {
        await dir.removeEntry(name, { recursive: true });
      } catch (e) {
        if (!isNotFound(e)) throw e;
      }
    },
    async listDirs(path) {
      const dir = await dirAt(safePath(path).split("/"), false);
      if (!dir) return [];
      const names: string[] = [];
      for await (const [name, handle] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) if (handle.kind === "directory") names.push(name);
      return names;
    },
  };
}
