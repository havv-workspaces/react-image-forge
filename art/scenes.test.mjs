import { test } from "node:test";
import assert from "node:assert/strict";
import { SCENES, VARIANTS, rng, sceneField } from "./scenes.mjs";

const GRID = 20;
function sample(scene, variant, seed = 5) {
  const field = sceneField(scene, variant, rng(seed));
  const out = [];
  for (let gy = 0; gy < GRID; gy++) for (let gx = 0; gx < GRID; gx++) out.push(field((gx + 0.5) / GRID, (gy + 0.5) / GRID));
  return out;
}
const key = (c) => `${c.col.map(Math.round).join(",")}|${c.ang.toFixed(2)}`;

test("rng is reproducible and stays in [0, 1)", () => {
  const a = rng(7), b = rng(7);
  for (let i = 0; i < 100; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.notEqual(rng(7)(), rng(8)());
});

test("the three themes map to three different scenes and there are four variants", () => {
  assert.deepEqual(Object.keys(SCENES).sort(), ["dark", "light", "neutral"]);
  assert.equal(new Set(Object.values(SCENES)).size, 3);
  assert.equal(VARIANTS, 4);
});

for (const scene of Object.values(SCENES)) {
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

  test(`${scene}: the four variants are different layouts (at least 25% of the sampled cells differ from each other)`, () => {
    for (let a = 1; a <= VARIANTS; a++) {
      for (let b = a + 1; b <= VARIANTS; b++) {
        const sa = sample(scene, a).map(key), sb = sample(scene, b).map(key);
        const differing = sa.filter((k, i) => k !== sb[i]).length / sa.length;
        assert.ok(differing >= 0.25, `${scene} variants ${a} and ${b} differ in only ${(differing * 100).toFixed(0)}%`);
      }
    }
  });
}

test("a variant outside 1..4 is refused instead of silently reusing another", () => {
  assert.throws(() => sceneField("starry", 0, rng(1)), /variant/);
  assert.throws(() => sceneField("starry", 5, rng(1)), /variant/);
  assert.throws(() => sceneField("nope", 1, rng(1)), /scene/);
});
