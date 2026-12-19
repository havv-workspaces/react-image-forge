// Saved projects: what the user made (the chosen photo, the 3D model, the look) kept on this device, so a reload does
// not lose it. Nothing leaves the browser. Files go to OPFS, the facts to IndexedDB; both are interfaces here so the
// rules (quota, safe paths, all-or-nothing saves, two-phase delete) are tested without a browser. Layout and cleanup
// follow docs/object-capture/05-data-and-api.md sections 2 and 3.
import { DEFAULT_LOOK, parseLook, type Look } from "../export/look";
import type { BlobStore, ProjectMetaStore, ProjectRecord } from "./types";

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** Relative path of plain segments: nothing that can climb out of the folder or name a hidden entry. */
export function safePath(path: string): string {
  if (path === "" || !path.split("/").every((s) => SEGMENT.test(s))) throw new Error("bad_path");
  return path;
}

export type Room = "ok" | "low" | "blocked";
/** Would `need` bytes fit? Under 5 % free (or not fitting) blocks, under 20 % free only warns; no figures means ok. */
export function roomVerdict(est: { quota: number; usage: number } | undefined, need: number): Room {
  if (!est || !(est.quota > 0)) return "ok";
  const free = est.quota - est.usage;
  if (need > free || free / est.quota < 0.05) return "blocked";
  return free / est.quota < 0.2 ? "low" : "ok";
}

const MAX_NAME = 120;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
const cleanName = (s: string) => s.replace(CONTROL, "").trim().slice(0, MAX_NAME) || "Untitled";
const PHOTO_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/bmp": "bmp" };
const sizeOf = (d: Blob | Uint8Array) => (d instanceof Blob ? d.size : d.byteLength);

export interface RepoDeps {
  blobs: BlobStore;
  meta: ProjectMetaStore;
  now?: () => number;
  newId?: () => string;
  estimate?: () => Promise<{ quota: number; usage: number } | undefined>;
  /** Runs `fn` while no other tab changes projects (a Web Lock); defaults to just running it. */
  lock?: <T>(fn: () => Promise<T>) => Promise<T>;
  /** Called after anything changed, so a list on screen can refresh. */
  onChange?: () => void;
  /** Called before the first save of a page's life (asks the browser not to evict the data). */
  persist?: () => void;
}

export interface SaveRun {
  name: string;
  photo?: { type: string; bytes: Blob | Uint8Array };
  glb: Uint8Array;
  vertices: number;
  faces: number;
  look: Look;
}
export interface OpenedProject {
  record: ProjectRecord;
  glb: Uint8Array;
  photo?: Blob;
}

export function createRepo(deps: RepoDeps) {
  const { blobs, meta } = deps;
  const now = deps.now ?? (() => Date.now());
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const lock = deps.lock ?? (<T>(fn: () => Promise<T>) => fn());
  const changed = () => deps.onChange?.();
  const dirOf = (id: string) => safePath(`projects/${id}`);
  let persisted = false;

  return {
    /** All-or-nothing: the files first, the record last; if anything fails what was written is removed. */
    async saveRun(run: SaveRun): Promise<string> {
      const need = sizeOf(run.glb) + (run.photo ? sizeOf(run.photo.bytes) : 0);
      const id = await lock(async () => {
        if (roomVerdict(await deps.estimate?.(), need) === "blocked") throw new Error("quota");
        if (!persisted) {
          persisted = true;
          deps.persist?.();
        }
        const id = newId();
        const dir = dirOf(id);
        try {
          const ext = run.photo ? (PHOTO_EXT[run.photo.type] ?? "img") : "";
          if (run.photo) await blobs.write(`${dir}/photo.${ext}`, run.photo.bytes);
          await blobs.write(`${dir}/mesh.glb`, run.glb);
          const t = now();
          await meta.put({ id, name: cleanName(run.name), createdAt: t, updatedAt: t, state: "ready", vertices: run.vertices, faces: run.faces, bytes: need, hasPhoto: !!run.photo, photoType: run.photo?.type, look: parseLook(run.look) });
        } catch {
          await blobs.removeTree(dir).catch(() => undefined);
          throw new Error("save_failed");
        }
        return id;
      });
      changed();
      return id;
    },

    async list(): Promise<ProjectRecord[]> {
      return (await meta.list()).filter((r) => r.state === "ready").sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async open(id: string): Promise<OpenedProject | undefined> {
      const rec = await meta.get(id);
      if (!rec || rec.state !== "ready") return undefined;
      const dir = dirOf(id);
      const mesh = await blobs.read(`${dir}/mesh.glb`);
      if (!mesh) return undefined;
      const ext = PHOTO_EXT[rec.photoType ?? ""] ?? "img";
      const file = rec.hasPhoto ? await blobs.read(`${dir}/photo.${ext}`) : undefined;
      const photo = file && file.slice(0, file.size, rec.photoType ?? "");
      return { record: { ...rec, look: parseLook(rec.look ?? DEFAULT_LOOK) }, glb: new Uint8Array(await mesh.arrayBuffer()), photo };
    },

    async saveLook(id: string, look: Look): Promise<void> {
      await lock(async () => {
        const rec = await meta.get(id);
        if (!rec || rec.state !== "ready") return;
        await meta.put({ ...rec, look: parseLook(look), updatedAt: now() });
      });
      changed();
    },

    /** Two phases: hide it first (so it is gone from the list at once), then remove the files, then the record. */
    async remove(id: string): Promise<void> {
      await lock(async () => {
        const rec = await meta.get(id);
        if (!rec) return;
        await meta.put({ ...rec, state: "deleting" });
        changed();
        await blobs.removeTree(dirOf(id));
        await meta.delete(id);
      });
      changed();
    },

    /** Finishes deletes a closed tab left half done. Returns how many it completed. */
    async finishDeletes(): Promise<number> {
      return lock(async () => {
        let done = 0;
        for (const rec of await meta.list()) {
          if (rec.state !== "deleting") continue;
          try {
            await blobs.removeTree(dirOf(rec.id));
            await meta.delete(rec.id);
            done++;
          } catch {
            // still not removable: tried again next time
          }
        }
        return done;
      });
    },

    /** Removes folders no record points to (a tab closed between writing the files and the record). */
    async sweepOrphans(): Promise<number> {
      return lock(async () => {
        const known = new Set((await meta.list()).map((r) => r.id));
        let swept = 0;
        for (const d of await blobs.listDirs("projects")) {
          if (known.has(d)) continue;
          await blobs.removeTree(safePath(`projects/${d}`)).catch(() => undefined);
          swept++;
        }
        return swept;
      });
    },
  };
}
export type ProjectRepo = ReturnType<typeof createRepo>;
