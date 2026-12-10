import { describe, expect, it } from "vitest";
import { THEMES } from "../themes";
import { SCENE_LOADERS } from "./loaders";
import type { MakeCanvas } from "./types";

/** A 2D context that only records the calls made on it (properties are ignored). */
function recorder() {
  const calls: string[] = [];
  const proxy: unknown = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "calls") return calls;
      if (prop === Symbol.toPrimitive) return () => 0;
      return (...args: unknown[]) => {
        for (const a of args) if (typeof a === "number" && !Number.isFinite(a)) throw new Error(`${String(prop)} got ${a}`);
        calls.push(String(prop));
        return proxy;
      };
    },
    set: () => true,
  });
  return { g: proxy as CanvasRenderingContext2D, calls };
}
/** Sprite canvases are recorders too; the number of them is the number of prerendered sprites. */
function kit() {
  const sprites: { width: number; height: number; getContext: () => CanvasRenderingContext2D }[] = [];
  const make: MakeCanvas = (width, height) => {
    const r = recorder();
    const c = { width, height, getContext: () => r.g };
    sprites.push(c);
    return c as unknown as ReturnType<MakeCanvas>;
  };
  return { make, sprites };
}

// what costs real time or memory when done every frame
const PER_FRAME_FORBIDDEN = ["createLinearGradient", "createRadialGradient", "createPattern", "createConicGradient", "getImageData", "putImageData", "createImageData", "fillText", "strokeText", "measureText"];

describe.each(THEMES)("%s scene", (theme) => {
  const load = () => SCENE_LOADERS[theme]();

  it("draws 600 frames at 1280x720 without throwing and within a small per-frame budget", async () => {
    const { createScene } = await load();
    const { g, calls } = recorder();
    const k = kit();
    const scene = createScene(g, 1280, 720, k.make);
    calls.length = 0;
    let worst = 0;
    for (let i = 0; i < 600; i++) {
      const before = calls.length;
      scene.draw(i * 33.3, 33.3);
      worst = Math.max(worst, calls.length - before);
    }
    expect(worst, "calls in the busiest frame").toBeLessThanOrEqual(400);
    expect(calls.length / 600, "calls per frame on average").toBeLessThanOrEqual(300);
    expect(calls.length).toBeGreaterThan(600); // it does draw something every frame
  });

  it("does nothing expensive per frame: no gradients, patterns, text or pixel reads (those are made once, as sprites)", async () => {
    const { createScene } = await load();
    const { g, calls } = recorder();
    const scene = createScene(g, 1280, 720, kit().make);
    calls.length = 0;
    for (let i = 0; i < 120; i++) scene.draw(i * 33.3, 33.3);
    expect(calls.filter((c) => PER_FRAME_FORBIDDEN.includes(c))).toEqual([]);
  });

  it("makes a bounded number of sprites once, none larger than the canvas itself (the terminal's rain layer is canvas-sized)", async () => {
    const { createScene } = await load();
    const k = kit();
    createScene(recorder().g, 1280, 720, k.make);
    expect(k.sprites.length).toBeLessThanOrEqual(24);
    for (const s of k.sprites) expect(s.width * s.height).toBeLessThanOrEqual(1280 * 720);
    expect(k.sprites.filter((s) => s.width * s.height > 512 * 512).length).toBeLessThanOrEqual(1); // at most one canvas-sized layer
  });

  it("survives resizing to nothing, to a phone and to a huge window, and keeps drawing", async () => {
    const { createScene } = await load();
    const { g, calls } = recorder();
    const scene = createScene(g, 1280, 720, kit().make);
    for (const [w, h] of [[0, 0], [1, 1], [375, 812], [1280, 720], [4000, 3000]] as const) {
      scene.resize(w, h);
      expect(() => scene.draw(1000, 33)).not.toThrow();
    }
    calls.length = 0;
    scene.draw(2000, 33);
    expect(calls.length).toBeGreaterThan(0);
  });

  it("copes with a long pause (a huge time step) and with time going backwards", async () => {
    const { createScene } = await load();
    const scene = createScene(recorder().g, 640, 360, kit().make);
    expect(() => {
      scene.draw(1e9, 1e9);
      scene.draw(5, -20);
      scene.draw(Number.MAX_SAFE_INTEGER, 100);
    }).not.toThrow();
  });
});

describe("notebook labels on a very narrow canvas", () => {
  it("are never drawn left of the canvas", async () => {
    const { createScene } = await SCENE_LOADERS.notebook();
    const xs: number[] = [];
    const g = new Proxy(function () {}, {
      get: (_t, p) => (...a: unknown[]) => { if (p === "drawImage") xs.push(a[1] as number); return g; },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    const scene = createScene(g, 250, 600, kit().make);
    scene.draw(1000, 33);
    expect(xs.length).toBeGreaterThan(0);
    for (const x of xs) expect(x).toBeGreaterThanOrEqual(0);
  });
});

describe("loaders", () => {
  it("have one loader per theme, each a lazy import that resolves to createScene", async () => {
    expect(Object.keys(SCENE_LOADERS).sort()).toEqual([...THEMES].sort());
    for (const t of THEMES) expect(typeof (await SCENE_LOADERS[t]()).createScene).toBe("function");
  });
});
