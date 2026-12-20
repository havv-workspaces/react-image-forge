import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_LOOK } from "../export/look";
import { memoryBlobs, memoryMeta } from "./memory";
import { createRepo, roomVerdict, safePath, type ProjectRepo } from "./projects";

const GIB = 2 ** 30;
const photo = { name: "My Speaker.JPG", type: "image/jpeg", bytes: new Uint8Array([1, 2, 3]) };
const glb = new Uint8Array([9, 8, 7, 6]);

let blobs: ReturnType<typeof memoryBlobs>;
let meta: ReturnType<typeof memoryMeta>;
let clock = 1000;
let n = 0;
let estimate: () => Promise<{ quota: number; usage: number } | undefined>;
let repo: ProjectRepo;

beforeEach(() => {
  blobs = memoryBlobs();
  meta = memoryMeta();
  clock = 1000;
  n = 0;
  estimate = async () => ({ quota: 10 * GIB, usage: 1 * GIB });
  repo = createRepo({ blobs, meta, now: () => clock++, newId: () => `id${++n}`, estimate });
});

const run = (name = "Speaker") => repo.saveRun({ name, photo, glb, vertices: 10, faces: 20, look: DEFAULT_LOOK });

describe("roomVerdict", () => {
  it("is ok with plenty free, low under 20 % free, blocked under 5 % or when the data does not fit", () => {
    expect(roomVerdict({ quota: 100, usage: 10 }, 5)).toBe("ok");
    expect(roomVerdict({ quota: 100, usage: 85 }, 1)).toBe("low");
    expect(roomVerdict({ quota: 100, usage: 96 }, 1)).toBe("blocked");
    expect(roomVerdict({ quota: 100, usage: 50 }, 60)).toBe("blocked");
  });
  it("trusts the save when the browser gives no figures", () => {
    expect(roomVerdict(undefined, 1e12)).toBe("ok");
  });
});

describe("safePath", () => {
  it("accepts plain relative paths and refuses anything that could leave the folder", () => {
    expect(safePath("projects/id1/mesh.glb")).toBe("projects/id1/mesh.glb");
    for (const bad of ["", "/abs", "a/../b", "a//b", "a/./b", "..", "a\\b", "a/b/", ".hidden", "a/\u0000"]) expect(() => safePath(bad)).toThrow("bad_path");
  });
});

describe("saving a run", () => {
  it("stores the photo and the model as files and the facts as a record", async () => {
    const id = await run();
    expect(id).toBe("id1");
    const [rec] = await repo.list();
    expect(rec).toMatchObject({ id: "id1", name: "Speaker", vertices: 10, faces: 20, bytes: 3 + 4, hasPhoto: true });
    const open = await repo.open(id);
    expect([...open!.glb]).toEqual([...glb]);
    expect(open!.photo!.type).toBe("image/jpeg");
    expect(open!.record.look).toEqual(DEFAULT_LOOK);
  });

  it("never puts the user's file name in a path", async () => {
    await run();
    expect([...blobs.paths()].every((p) => /^projects\/id1\/(photo\.jpg|mesh\.glb)$/.test(p))).toBe(true);
  });

  it("lists the newest first and keeps the name short and printable", async () => {
    await run("first");
    await run("x".repeat(500) + "\u0007");
    const names = (await repo.list()).map((r) => r.name);
    expect(names[0]!.length).toBe(120);
    expect(names[0]).not.toContain("\u0007");
    expect(names[1]).toBe("first");
  });

  it("refuses with `quota` when the storage is nearly full, and leaves nothing behind", async () => {
    estimate = async () => ({ quota: 100, usage: 99 });
    repo = createRepo({ blobs, meta, estimate });
    await expect(run()).rejects.toThrow("quota");
    expect(blobs.paths().size).toBe(0);
    expect(await repo.list()).toEqual([]);
  });

  it("removes what it wrote when a write fails half way", async () => {
    blobs.failOn("mesh.glb");
    await expect(run()).rejects.toThrow("save_failed");
    expect(blobs.paths().size).toBe(0);
    expect(await repo.list()).toEqual([]);
  });

  it("works without a photo (a model opened from a file)", async () => {
    const id = await repo.saveRun({ name: "m", glb, vertices: 1, faces: 1, look: DEFAULT_LOOK });
    expect((await repo.open(id))!.photo).toBeUndefined();
  });
});

describe("looks", () => {
  it("saves the look and gives back a clean copy", async () => {
    const id = await run();
    await repo.saveLook(id, { lighting: "outdoor", background: { kind: "color", hex: "#112233" }, groundShadow: false });
    expect((await repo.open(id))!.record.look).toEqual({ lighting: "outdoor", background: { kind: "color", hex: "#112233" }, groundShadow: false });
  });
  it("replaces a damaged stored look with the default instead of failing", async () => {
    const id = await run();
    const rec = (await meta.get(id))!;
    await meta.put({ ...rec, look: { lighting: "bogus", background: { kind: "color", hex: "javascript:1" }, groundShadow: "yes" } as never });
    expect((await repo.open(id))!.record.look).toEqual(DEFAULT_LOOK);
  });
  it("ignores a look for a project that is gone", async () => {
    await expect(repo.saveLook("nope", DEFAULT_LOOK)).resolves.toBeUndefined();
  });
});

describe("deleting", () => {
  it("removes the files and the record", async () => {
    const id = await run();
    await repo.remove(id);
    expect(await repo.list()).toEqual([]);
    expect(blobs.paths().size).toBe(0);
    expect(await repo.open(id)).toBeUndefined();
  });

  it("hides a project the moment deleting starts and finishes the job later if the tab dies half way", async () => {
    const id = await run();
    blobs.failOn("projects/");
    await expect(repo.remove(id)).rejects.toThrow();
    expect(await repo.list()).toEqual([]); // marked deleting: not shown
    expect(await repo.open(id)).toBeUndefined();
    blobs.failOn(null);
    expect(await repo.finishDeletes()).toBe(1);
    expect(blobs.paths().size).toBe(0);
    expect(await meta.list()).toEqual([]);
  });

  it("sweeps folders that have no record (a tab closed between writing files and the record)", async () => {
    await blobs.write("projects/ghost/mesh.glb", glb);
    await run();
    expect(await repo.sweepOrphans()).toBe(1);
    expect([...blobs.paths()].some((p) => p.includes("ghost"))).toBe(false);
    expect((await repo.list()).length).toBe(1);
  });
});
