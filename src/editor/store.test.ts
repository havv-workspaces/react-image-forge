import { describe, expect, it } from "vitest";
import { sha256Hex } from "./hash";
import { defaultRecipe, sanitize } from "./recipe";
import { RecipeStore, type Backend } from "./store";

function memoryBackend(): Backend & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (k) => data.get(k),
    put: async (k, v) => void data.set(k, v),
    delete: async (k) => void data.delete(k),
    clear: async () => data.clear(),
    count: async () => data.size,
  };
}
const failing = (): Backend => {
  const boom = async () => {
    throw new Error("QuotaExceededError");
  };
  return { get: boom, put: boom, clear: boom, count: boom };
};

describe("RecipeStore", () => {
  it("saves and restores a recipe by the hash of the source", async () => {
    const s = new RecipeStore(memoryBackend());
    const r = sanitize({ exposure: 1, rotate: 90, curve: [[0, 0.1], [1, 0.9]] });
    await s.save("aa", r);
    expect(await s.load("aa")).toEqual(r);
    expect(await s.load("bb")).toBeNull();
  });
  it("an identity recipe is not stored, and clears an earlier one", async () => {
    const b = memoryBackend();
    const s = new RecipeStore(b);
    await s.save("aa", sanitize({ exposure: 1 }));
    expect(b.data.size).toBe(1);
    await s.save("aa", defaultRecipe());
    expect(b.data.size).toBe(0);
    expect(await s.load("aa")).toBeNull();
  });
  it("a recipe from an older version (missing fields) or a damaged value loads with defaults, never throws", async () => {
    const b = memoryBackend();
    b.data.set("old", { v: 1, exposure: 0.5 });
    b.data.set("junk", "not an object");
    b.data.set("nan", { exposure: Number.NaN, rotate: 33 });
    const s = new RecipeStore(b);
    expect(await s.load("old")).toEqual({ ...defaultRecipe(), exposure: 0.5 });
    expect(await s.load("junk")).toBeNull();
    expect(await s.load("nan")).toBeNull(); // sanitised to the identity: nothing to restore
  });
  it("clearAll removes every saved edit", async () => {
    const b = memoryBackend();
    const s = new RecipeStore(b);
    await s.save("a", sanitize({ exposure: 1 }));
    await s.save("b", sanitize({ contrast: 1 }));
    expect(await s.isEmpty()).toBe(false);
    await s.clearAll();
    expect(await s.isEmpty()).toBe(true);
    expect(await s.load("a")).toBeNull();
  });
  it("without a backend (private mode) edits live in memory for the session and persistent is false", async () => {
    const s = new RecipeStore(null);
    expect(s.persistent).toBe(false);
    await s.save("aa", sanitize({ exposure: 1 }));
    expect((await s.load("aa"))?.exposure).toBe(1);
    await s.clearAll();
    expect(await s.load("aa")).toBeNull();
  });
  it("a backend that fails at runtime degrades to memory once and keeps working", async () => {
    const s = new RecipeStore(failing());
    expect(s.persistent).toBe(true);
    await s.save("aa", sanitize({ exposure: 1 }));
    expect(s.persistent).toBe(false);
    expect((await s.load("aa"))?.exposure).toBe(1);
    expect(await s.isEmpty()).toBe(false);
  });
  it("attaching a backend later keeps what was saved in the meantime and keeps the same store", async () => {
    const s = new RecipeStore(null);
    await s.save("early", sanitize({ exposure: 1 }));
    const b = memoryBackend();
    await s.attach(b);
    expect(s.persistent).toBe(true);
    expect(b.data.has("early")).toBe(true);
    expect((await s.load("early"))?.exposure).toBe(1);
    await s.attach(null);
    expect(s.persistent).toBe(true); // a missing backend never replaces a working one
  });
  it("reports the first degradation exactly once", async () => {
    const s = new RecipeStore(failing());
    const seen: number[] = [];
    s.onDegraded(() => seen.push(1));
    await s.save("a", sanitize({ exposure: 1 }));
    await s.save("b", sanitize({ exposure: 1 }));
    expect(seen).toEqual([1]);
  });
});

describe("sha256Hex", () => {
  it("is the lowercase hex SHA-256 of the file bytes", async () => {
    expect(await sha256Hex(new Blob(["abc"]))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await sha256Hex(new Blob([]))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});
