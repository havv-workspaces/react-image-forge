import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { applyBackground, availableVariants, backgroundUrls, createManifestLoader, loadVariant, nextVariant, parseManifest, pickVariant, saveVariant } from "./backgrounds";

const entry = (theme: string, n: number) => ({ n, avif: `${theme}-${n}.0123abcd.avif`, webp: `${theme}-${n}.0123abcd.webp` });
const good = { dark: [1, 2, 3, 4].map((n) => entry("dark", n)), light: [1, 2, 3, 4].map((n) => entry("light", n)), neutral: [1, 2, 3, 4].map((n) => entry("neutral", n)) };

afterEach(() => vi.unstubAllGlobals());

describe("pickVariant", () => {
  it("keeps a stored variant that is available", () => {
    expect(pickVariant("dark", 3, () => 0.99)).toBe(3);
  });
  it("picks a random available one when nothing valid is stored", () => {
    for (const stored of [null, 0, 5, -1, 2.5, Number.NaN]) {
      expect(pickVariant("dark", stored, () => 0)).toBe(1);
      expect(pickVariant("dark", stored, () => 0.999)).toBe(4);
    }
  });
  it("only ever picks from the variants the manifest really has", () => {
    expect(pickVariant("dark", 4, () => 0, [1, 2, 3])).toBe(1); // stored 4 is not available
    expect(pickVariant("dark", null, () => 0.999, [2, 3])).toBe(3);
    expect(pickVariant("dark", null, () => 0.5, [])).toBe(1); // nothing available: a harmless default
  });
});

describe("nextVariant", () => {
  it("cycles 1, 2, 3, 4, 1", () => {
    expect([1, 2, 3, 4].map((n) => nextVariant(n))).toEqual([2, 3, 4, 1]);
  });
  it("recovers from a value outside the range", () => {
    expect(nextVariant(0)).toBe(1);
    expect(nextVariant(9)).toBe(1);
  });
  it("skips variants that are missing from the manifest", () => {
    expect(nextVariant(1, [1, 3, 4])).toBe(3);
    expect(nextVariant(4, [1, 3, 4])).toBe(1);
    expect(nextVariant(2, [1, 3, 4])).toBe(3);
  });
});

describe("parseManifest and backgroundUrls", () => {
  it("accepts the generated manifest", () => {
    const m = parseManifest(good);
    expect(backgroundUrls(m, "dark", 2)).toEqual({ avif: "/backgrounds/dark-2.0123abcd.avif", webp: "/backgrounds/dark-2.0123abcd.webp" });
  });
  it("drops entries whose file names are not plain generated names (no path, no scheme, no quotes)", () => {
    const evil = {
      dark: [
        { n: 1, avif: "../x.avif", webp: "dark-1.0123abcd.webp" },
        { n: 2, avif: "https://evil.example/a.avif", webp: "dark-2.0123abcd.webp" },
        { n: 3, avif: 'dark-3.0123abcd.avif");x:url("', webp: "dark-3.0123abcd.webp" },
        entry("dark", 4),
      ],
    };
    const m = parseManifest(evil);
    expect(backgroundUrls(m, "dark", 1)).toBeNull();
    expect(backgroundUrls(m, "dark", 2)).toBeNull();
    expect(backgroundUrls(m, "dark", 3)).toBeNull();
    expect(backgroundUrls(m, "dark", 4)).not.toBeNull();
  });
  it("ties each file to its theme and variant number, and keeps n within 1..4", () => {
    const m = parseManifest({
      dark: [
        { n: 1, avif: "light-1.0123abcd.avif", webp: "dark-1.0123abcd.webp" }, // another theme's file
        { n: 2, avif: "dark-3.0123abcd.avif", webp: "dark-3.0123abcd.webp" }, // another variant's file
        { n: 7, avif: "dark-7.0123abcd.avif", webp: "dark-7.0123abcd.webp" }, // out of range
        entry("dark", 4),
      ],
    });
    expect(m.dark!.map((e) => e.n)).toEqual([4]);
  });
  it("keeps only the three known themes, a bounded list, and never touches the prototype", () => {
    const m = parseManifest(JSON.parse('{"__proto__":[{"n":1,"avif":"dark-1.0123abcd.avif","webp":"dark-1.0123abcd.webp"}],"other":[],"dark":' + JSON.stringify(Array.from({ length: 50 }, (_, i) => entry("dark", (i % 9) + 1))) + "}"));
    expect(Object.keys(m)).toEqual(["dark"]);
    expect(Object.getPrototypeOf(m)).toBeNull();
    expect(m.dark!.length).toBeLessThanOrEqual(8);
  });
  it("lists the available variant numbers in order", () => {
    expect(availableVariants(parseManifest(good), "dark")).toEqual([1, 2, 3, 4]);
    expect(availableVariants(parseManifest(null), "dark")).toEqual([]);
  });
  it("copes with anything that is not a manifest", () => {
    for (const bad of [null, 5, "x", [], { dark: "no" }, { dark: [null, 3] }]) expect(() => parseManifest(bad)).not.toThrow();
    expect(backgroundUrls(parseManifest(null), "dark", 1)).toBeNull();
  });
});

describe("loadVariant and saveVariant", () => {
  it("round-trips through localStorage under bg:<theme>", () => {
    const store: Record<string, string> = {};
    vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v) });
    saveVariant("neutral", 3);
    expect(store["bg:neutral"]).toBe("3");
    expect(loadVariant("neutral")).toBe(3);
    expect(loadVariant("dark")).toBeNull();
  });
  it("works without storage (private window) and ignores garbage", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(loadVariant("dark")).toBeNull();
    expect(() => saveVariant("dark", 2)).not.toThrow();
    vi.stubGlobal("localStorage", { getItem: () => "abc", setItem: () => undefined });
    expect(loadVariant("dark")).toBeNull();
  });
});

describe("applyBackground", () => {
  function root() {
    const props: Record<string, string> = {};
    const data: Record<string, string> = {};
    return {
      el: { style: { setProperty: (k: string, v: string) => void (props[k] = v), removeProperty: (k: string) => void delete props[k] }, dataset: data } as unknown as HTMLElement,
      props,
      data,
    };
  }
  it("sets an image-set with AVIF first and WebP behind it, and the variant number", () => {
    const r = root();
    applyBackground({ avif: "/backgrounds/a.avif", webp: "/backgrounds/a.webp" }, 3, r.el);
    expect(r.props["--bg-art"]).toBe('image-set(url("/backgrounds/a.avif") type("image/avif"), url("/backgrounds/a.webp") type("image/webp"))');
    expect(r.data.bg).toBe("3");
  });
  it("with no picture it removes the property so the plain theme colour shows", () => {
    const r = root();
    applyBackground({ avif: "/backgrounds/a.avif", webp: "/backgrounds/a.webp" }, 1, r.el);
    applyBackground(null, 1, r.el);
    expect(r.props["--bg-art"]).toBeUndefined();
    expect(r.data.bg).toBeUndefined();
  });
});

describe("createManifestLoader", () => {
  it("fetches once and shares the result", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(good)));
    const load = createManifestLoader(fetcher as unknown as typeof fetch);
    const [a, b] = await Promise.all([load(), load()]);
    expect(a).toBe(b);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("callers that arrive while the first request is failing get an empty manifest, never a rejection", async () => {
    const fetcher = (async () => { await new Promise((r) => setTimeout(r, 5)); throw new TypeError("offline"); }) as unknown as typeof fetch;
    const load = createManifestLoader(fetcher);
    const results = await Promise.all([load(), load(), load()]);
    expect(results).toEqual([{}, {}, {}]);
  });

  it("does not remember a failure: the next call tries again", async () => {
    let calls = 0;
    const fetcher = (async () => {
      if (++calls === 1) throw new TypeError("offline");
      if (calls === 2) return new Response("nope", { status: 404 });
      return new Response(JSON.stringify(good));
    }) as unknown as typeof fetch;
    const load = createManifestLoader(fetcher);
    expect(await load()).toEqual({});
    expect(await load()).toEqual({});
    expect(Object.keys(await load())).toContain("dark");
    expect(calls).toBe(3);
  });
});

describe("background.css", () => {
  const css = fs.readFileSync("src/theme/background.css", "utf8");
  it("keeps the theme colour in its own property, so a browser that cannot read image-set() still shows it", () => {
    expect(css).toMatch(/background-color:\s*var\(--bg\)/);
    expect(css).not.toMatch(/background:[^;]*var\(--bg-art/); // the shorthand would be dropped with the picture
    expect(css).toMatch(/background-image:\s*var\(--bg-art/);
  });
});
