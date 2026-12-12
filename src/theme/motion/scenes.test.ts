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

/** A context that keeps the arguments of the calls named in `keep`. */
function capture(keep: string[]) {
  const seen: Record<string, number[][]> = {};
  const g: unknown = new Proxy(function () {}, {
    get: (_t, p) => (...a: unknown[]) => { if (keep.includes(String(p))) (seen[String(p)] ??= []).push(a.filter((x): x is number => typeof x === "number")); return g; },
    set: () => true,
  });
  return { g: g as CanvasRenderingContext2D, seen };
}

describe("scene details", () => {
  it("notebook: the line reaches the pen dot (it ends exactly where the dot is drawn)", async () => {
    const { createScene } = await SCENE_LOADERS.notebook();
    const c = capture(["lineTo", "arc"]);
    const scene = createScene(c.g, 1000, 600, kit().make);
    scene.draw(7000, 33);
    const last = c.seen.lineTo!.at(-1)!;
    const dot = c.seen.arc!.at(-1)!;
    expect(last[0]).toBeCloseTo(dot[0]!, 3);
    expect(last[1]).toBeCloseTo(dot[1]!, 3);
  });

  it("terminal: a column that moves several rows in one frame leaves no gaps in its trail, also at the slow rate", async () => {
    const { createScene } = await SCENE_LOADERS.terminal();
    for (const dt of [33, 66, 100]) {
      const trailCalls = capture(["drawImage"]);
      const made: unknown[] = [];
      const make: MakeCanvas = (width, height) => {
        const index = made.length; // the atlas is made first, the rain layer second
        const c = { width, height, getContext: () => (index === 1 ? trailCalls.g : recorder().g) };
        made.push(c);
        return c as unknown as ReturnType<MakeCanvas>;
      };
      const scene = createScene(recorder().g, 440, 880, make); // 20 columns, 40 rows
      for (let i = 0; i < 80; i++) scene.draw(i * dt, dt);
      const byColumn = new Map<number, number[]>();
      for (const a of trailCalls.seen.drawImage!) {
        if (a.length !== 8) continue; // the drawImage(atlas, sx, sy, sw, sh, dx, dy, dw, dh) calls only (8 numbers)
        const [dx, dy] = [a[4]!, a[5]!];
        byColumn.set(dx, [...(byColumn.get(dx) ?? []), dy]);
      }
      expect(byColumn.size, `columns drawn at dt ${dt}`).toBeGreaterThan(10);
      for (const [dx, rows] of byColumn) {
        for (let i = 1; i < rows.length; i++) {
          const step = rows[i]! - rows[i - 1]!;
          if (step < 0) continue; // the column wrapped to the top
          expect(step, `column ${dx} at dt ${dt}`).toBeLessThanOrEqual(22); // one row (CELL) at a time, no skipped rows
        }
      }
    }
  });

  it("every scene: resizing to the size it already has allocates nothing and keeps its state", async () => {
    for (const theme of THEMES) {
      const { createScene } = await SCENE_LOADERS[theme]();
      const k = kit();
      const scene = createScene(recorder().g, 640, 360, k.make);
      const before = k.sprites.length;
      scene.resize(640, 360);
      expect(k.sprites.length, theme).toBe(before);
    }
  });

  it("terminal: a change of height alone keeps the columns where they are (a phone's address bar must not restart the rain)", async () => {
    const { createScene } = await SCENE_LOADERS.terminal();
    const trail = capture(["drawImage"]);
    let created = 0;
    const make: MakeCanvas = (width, height) => {
      created++;
      return { width, height, getContext: () => (created >= 2 ? trail.g : recorder().g) } as unknown as ReturnType<MakeCanvas>;
    };
    const scene = createScene(recorder().g, 440, 880, make);
    const rowsOf = () => {
      const out = new Map<number, number>();
      for (const a of trail.seen.drawImage!.filter((x) => x.length === 8)) out.set(a[4]!, a[5]!);
      return out;
    };
    for (let i = 0; i < 20; i++) scene.draw(i * 33, 33);
    const before = rowsOf();
    scene.resize(440, 800);
    trail.seen.drawImage!.length = 0;
    scene.draw(21 * 33, 33);
    const after = rowsOf();
    expect(after.size).toBeGreaterThan(0);
    for (const [dx, dy] of after) {
      const prev = before.get(dx)!;
      // it carried on from where it was (or wrapped to the top), it did not jump to a new random row
      expect(Math.abs(dy - prev) <= 22 * 4 || dy < 44, `column ${dx} went from ${prev} to ${dy}`).toBe(true);
    }
  });
});

describe("loaders", () => {
  it("have one loader per theme, each a lazy import that resolves to createScene", async () => {
    expect(Object.keys(SCENE_LOADERS).sort()).toEqual([...THEMES].sort());
    for (const t of THEMES) expect(typeof (await SCENE_LOADERS[t]()).createScene).toBe("function");
  });
});
