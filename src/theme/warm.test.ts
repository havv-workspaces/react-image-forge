import { describe, expect, it, vi } from "vitest";
import { forgetWarmed, warmPictures } from "./warm";
import type { BackgroundManifest } from "./backgrounds";

const manifest: BackgroundManifest = Object.assign(Object.create(null), {
  starry: [{ n: 1, avif: "starry-1.aaaaaaaa.avif", webp: "starry-1.aaaaaaaa.webp" }, { n: 2, avif: "starry-2.bbbbbbbb.avif", webp: "starry-2.bbbbbbbb.webp" }],
  terminal: [{ n: 1, avif: "terminal-1.cccccccc.avif", webp: "terminal-1.cccccccc.webp" }],
});

function fakeImages(decode: (src: string) => Promise<void>) {
  const srcs: string[] = [];
  const make = () => {
    const img = { set src(v: string) { srcs.push(v); }, decode: () => decode(srcs.at(-1)!) };
    return img as unknown as HTMLImageElement;
  };
  return { make, srcs };
}

import { beforeEach } from "vitest";
beforeEach(() => forgetWarmed());

describe("warmPictures (the pictures of the scene about to be shown are decoded before the sweep starts)", () => {
  it("loads every variant of that theme only, in the format the page will use", async () => {
    const f = fakeImages(async () => undefined);
    await warmPictures("starry", { load: async () => manifest, makeImage: f.make });
    expect(f.srcs.sort()).toEqual(["/backgrounds/starry-1.aaaaaaaa.avif", "/backgrounds/starry-2.bbbbbbbb.avif", "/brand/mun-cat-starry-384.webp"].sort()); // the scene's cat too
  });
  it("never rejects: a picture that fails to decode, a theme without pictures or a failing manifest all just resolve", async () => {
    await expect(warmPictures("starry", { load: async () => manifest, makeImage: fakeImages(async () => { throw new Error("bad"); }).make })).resolves.toBeUndefined();
    await expect(warmPictures("workshop", { load: async () => manifest, makeImage: fakeImages(async () => undefined).make })).resolves.toBeUndefined();
    await expect(warmPictures("starry", { load: async () => { throw new Error("offline"); }, makeImage: fakeImages(async () => undefined).make })).resolves.toBeUndefined();
  });
  it("gives up waiting after the timeout, so a slow network never holds the switch", async () => {
    vi.useFakeTimers();
    try {
      const f = fakeImages(() => new Promise(() => undefined)); // never decodes
      let done = false;
      void warmPictures("terminal", { load: async () => manifest, makeImage: f.make, timeoutMs: 300 }).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(299);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to the WebP file where the AVIF one cannot be decoded", async () => {
    const srcs: string[] = [];
    const make = () => ({ set src(v: string) { srcs.push(v); }, decode: () => (srcs.at(-1)!.endsWith(".avif") ? Promise.reject(new Error("no avif")) : Promise.resolve()) }) as unknown as HTMLImageElement;
    await warmPictures("terminal", { load: async () => manifest, makeImage: make });
    expect(srcs.filter((x) => x.startsWith("/backgrounds/"))).toEqual(["/backgrounds/terminal-1.cccccccc.avif", "/backgrounds/terminal-1.cccccccc.webp"]);
  });
  it("does not wait again for a scene that was already warmed (the second visit is instant)", async () => {
    const f = fakeImages(async () => undefined);
    await warmPictures("starry", { load: async () => manifest, makeImage: f.make });
    const n = f.srcs.length;
    const never = fakeImages(() => new Promise(() => undefined));
    const t0 = Date.now();
    await warmPictures("starry", { load: async () => manifest, makeImage: never.make, timeoutMs: 5000 });
    expect(Date.now() - t0).toBeLessThan(200);
    expect(never.srcs.length).toBe(0);
    expect(n).toBeGreaterThan(0);
  });
  it("a scene whose pictures timed out is not marked as warmed", async () => {
    vi.useFakeTimers();
    try {
      const stuck = fakeImages(() => new Promise(() => undefined));
      const p = warmPictures("terminal", { load: async () => manifest, makeImage: stuck.make, timeoutMs: 100 });
      await vi.advanceTimersByTimeAsync(150);
      await p;
      const again = fakeImages(async () => undefined);
      await warmPictures("terminal", { load: async () => manifest, makeImage: again.make });
      expect(again.srcs.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it("a cat that fails to load does not stop the scene from counting as warmed, and is asked for once", async () => {
    const srcs: string[] = [];
    const make = () => ({ set src(v: string) { srcs.push(v); }, decode: () => (srcs.at(-1)!.includes("/brand/") ? Promise.reject(new Error("404")) : Promise.resolve()) }) as unknown as HTMLImageElement;
    await warmPictures("starry", { load: async () => manifest, makeImage: make });
    expect(srcs.filter((x) => x.includes("/brand/")).length).toBe(1);
    const again = fakeImages(() => new Promise(() => undefined));
    const t0 = Date.now();
    await warmPictures("starry", { load: async () => manifest, makeImage: again.make, timeoutMs: 5000 });
    expect(Date.now() - t0).toBeLessThan(200);
  });
});
