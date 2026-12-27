import { describe, expect, it } from "vitest";
import { purgeHalfModels, withModelLock } from "./modelLock";

/** One exclusive lock, granted in the order asked. */
function fakeLocks() {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, work: () => Promise<unknown>) => {
      const turn = tail.then(() => work());
      tail = turn.catch(() => undefined);
      return turn;
    },
  } as unknown as LockManager;
}
/** Cache Storage with one half-downloaded model. */
function halfModel() {
  const names = ["models-abc"];
  const storage = {
    keys: async () => [...names],
    open: async () => ({ keys: async () => [] }),
    delete: async (n: string) => names.splice(names.indexOf(n), 1).length > 0,
  } as unknown as CacheStorage;
  return { names, storage };
}

describe("purgeHalfModels", () => {
  it("removes a half download at once when nobody is downloading", async () => {
    const t = halfModel();
    await purgeHalfModels(fakeLocks(), t.storage);
    expect(t.names).toEqual([]);
  });
  it("waits for a download under way, so another tab's model is not deleted under it", async () => {
    const t = halfModel();
    const locks = fakeLocks();
    let finish!: () => void;
    const download = withModelLock(locks, () => new Promise<void>((r) => (finish = r)));
    const purge = purgeHalfModels(locks, t.storage);
    await new Promise((r) => setTimeout(r, 10));
    expect(t.names).toEqual(["models-abc"]);
    finish();
    await download;
    await purge;
    expect(t.names).toEqual([]);
  });
  it("still works without the Locks API", async () => {
    const t = halfModel();
    await purgeHalfModels(undefined, t.storage);
    expect(t.names).toEqual([]);
  });
});
