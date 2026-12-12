import { test } from "node:test";
import assert from "node:assert/strict";
import { SCENES, VARIANTS, rng, sceneField, FLOW_SCENES, DRAWN_SCENES } from "./scenes.mjs";
import { drawScene } from "./drawn.mjs";

const GRID = 20;
function sample(scene, variant, seed = 5) {
  const field = sceneField(scene, variant, rng(seed));
  const out = [];
  for (let gy = 0; gy < GRID; gy++) for (let gx = 0; gx < GRID; gx++) out.push(field((gx + 0.5) / GRID, (gy + 0.5) / GRID));
  return out;
}
const key = (c) => `${c.col.map(Math.round).join(",")}|${c.ang.toFixed(2)}`;

/** A canvas context that only records what is asked of it (and refuses numbers that cannot be drawn). */
function recorder() {
  const log = [];
  const check = (name, args) => {
    for (const a of args) if (typeof a === "number") assert.ok(Number.isFinite(a), `${name} got ${a}`);
  };
  const make = () =>
    new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === "log") return log;
        if (prop === Symbol.toPrimitive) return () => 0;
        return (...args) => {
          check(String(prop), args);
          log.push([String(prop), ...args.map((a) => (typeof a === "number" ? Math.round(a * 100) / 100 : typeof a === "string" ? a : typeof a)) ]);
          return make();
        };
      },
      set(_t, prop, value) {
        log.push(["=" + String(prop), typeof value === "string" || typeof value === "number" ? value : typeof value]);
        return true;
      },
    });
  const g = make();
  return { g, log };
}

test("rng is reproducible and stays in [0, 1)", () => {
  const a = rng(7), b = rng(7);
  for (let i = 0; i < 100; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.notEqual(rng(7)(), rng(8)());
});

test("the four themes map to four different scenes and there are two variants", () => {
  assert.deepEqual(Object.keys(SCENES).sort(), ["notebook", "starry", "terminal", "workshop"]);
  assert.equal(new Set(Object.values(SCENES)).size, 4);
  assert.equal(VARIANTS, 2);
  assert.deepEqual([...FLOW_SCENES, ...DRAWN_SCENES].sort(), Object.values(SCENES).sort());
});

for (const scene of FLOW_SCENES) {
  test(`${scene}: the same variant and seed give the same picture`, () => {
    for (let v = 1; v <= VARIANTS; v++) assert.deepEqual(sample(scene, v).map(key), sample(scene, v).map(key));
  });

  test(`${scene}: every stroke is drawable (finite numbers, colours within 0..255)`, () => {
    for (let v = 1; v <= VARIANTS; v++) {
      for (const c of sample(scene, v)) {
        assert.ok(Number.isFinite(c.ang) && Number.isFinite(c.len) && Number.isFinite(c.w) && Number.isFinite(c.j));
        assert.ok(c.len > 0 && c.w > 0);
        assert.equal(c.col.length, 3);
        for (const ch of c.col) assert.ok(ch >= 0 && ch <= 255, `channel ${ch}`);
      }
    }
  });

  test(`${scene}: the variants are different layouts (at least 25% of the sampled cells differ)`, () => {
    const sa = sample(scene, 1).map(key), sb = sample(scene, 2).map(key);
    const differing = sa.filter((k, i) => k !== sb[i]).length / sa.length;
    assert.ok(differing >= 0.25, `${scene} differ in only ${(differing * 100).toFixed(0)}%`);
  });
}

for (const scene of DRAWN_SCENES) {
  const run = (variant) => {
    const r = recorder();
    drawScene(r.g, scene, variant, 1600, 1000);
    return r.log;
  };

  test(`${scene}: the same variant gives the same drawing, and it never asks for a number that cannot be drawn`, () => {
    for (let v = 1; v <= VARIANTS; v++) assert.deepEqual(run(v), run(v));
  });

  test(`${scene}: it really draws (a background plus many shapes) and the variants differ`, () => {
    const a = run(1), b = run(2);
    assert.ok(a.length > 150, `${scene} variant 1 made only ${a.length} calls`);
    assert.ok(a.length < 20000, `${scene} variant 1 made ${a.length} calls`);
    assert.notDeepEqual(a, b);
    assert.ok(a.some(([name]) => name === "fillRect"), "starts with a filled background");
  });

  test(`${scene}: it scales with the canvas (the same drawing at another size is the same calls with a scale)`, () => {
    const r = recorder();
    drawScene(r.g, scene, 1, 800, 500);
    assert.ok(r.log.some(([name, x, y]) => name === "scale" && Math.abs(x - 0.5) < 0.01 && Math.abs(y - 0.5) < 0.01));
  });
}

test("drawing a scene never uses Math.random (the pictures must be reproducible)", () => {
  const real = Math.random;
  Math.random = () => assert.fail("Math.random was called");
  try {
    for (const scene of DRAWN_SCENES) for (let v = 1; v <= VARIANTS; v++) drawScene(recorder().g, scene, v, 1600, 1000);
  } finally {
    Math.random = real;
  }
});

test("a variant outside 1..2 or an unknown scene is refused instead of silently reusing another", () => {
  assert.throws(() => sceneField("starry", 0, rng(1)), /variant/);
  assert.throws(() => sceneField("starry", 3, rng(1)), /variant/);
  assert.throws(() => sceneField("nope", 1, rng(1)), /scene/);
  assert.throws(() => drawScene(recorder().g, "notebook", 3, 100, 100), /variant/);
  assert.throws(() => drawScene(recorder().g, "nope", 1, 100, 100), /scene/);
});
