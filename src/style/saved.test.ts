import { describe, expect, it } from "vitest";
import { isSaved } from "./saved";

const sha = "a".repeat(64);
function storage(complete: boolean, manifest = true) {
  const opened: string[] = [];
  const s = {
    has: async (n: string) => n === `models-${sha}` || (n === "models-manifests" && manifest),
    open: async (n: string) => {
      opened.push(n);
      return {
        match: async (key: string) => {
          if (n === "models-manifests") return key === "/models/line-pen/manifest.json" ? new Response(JSON.stringify({ sha256: sha })) : undefined;
          return complete && key === "/models/line-pen/.complete" ? new Response("") : undefined;
        },
      };
    },
  } as unknown as CacheStorage;
  return { s, opened };
}

describe("isSaved", () => {
  it("is true only for a model whose download finished", async () => {
    expect(await isSaved("line-pen", storage(true).s)).toBe(true);
    expect(await isSaved("line-pen", storage(false).s)).toBe(false);
    expect(await isSaved("painter", storage(true).s)).toBe(false);
  });
  it("creates no cache while looking", async () => {
    const t = storage(true, false);
    expect(await isSaved("line-pen", t.s)).toBe(false);
    expect(t.opened).toEqual([]);
  });
  it("is false without Cache Storage", async () => {
    expect(await isSaved("line-pen", undefined)).toBe(false);
  });
});
