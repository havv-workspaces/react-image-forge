import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { sortSplatsFor, type SortableSpark } from "./splatSort";

const camAt = (x: number, y: number, z: number) => {
  const c = new THREE.PerspectiveCamera();
  c.position.set(x, y, z);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld(true);
  return c;
};

/**
 * A Spark like the real one in the ways that matter here: `update()` answers early, without sorting, while a sort is
 * running (it was started for some other view); otherwise it sorts for the camera it is given and returns when done. It
 * marks itself dirty on every call and never clears that. `busyFor` is how many waits the running sort still needs.
 */
function fakeSpark(busyFor: number) {
  let busy = busyFor;
  const s = {
    sorting: busy > 0,
    sortDirty: false,
    sortedCenter: new THREE.Vector3(1e9, 0, 0),
    sortedDir: new THREE.Vector3(0, 0, 1),
    updates: 0,
    updatesWhileBusy: 0,
    sleeps: 0,
    async update({ camera }: { scene: THREE.Scene; camera: THREE.Camera }) {
      s.updates++;
      s.sortDirty = true;
      if (s.sorting) {
        s.updatesWhileBusy++;
        return;
      }
      camera.getWorldPosition(s.sortedCenter);
      camera.getWorldDirection(s.sortedDir);
    },
    sleep: async () => {
      s.sleeps++;
      if (busy > 0 && --busy === 0) s.sorting = false;
    },
  };
  return s as typeof s & SortableSpark;
}
const opts = (s: { sleep: () => Promise<void> }, timeoutMs = 10_000) => ({ sleep: s.sleep, timeoutMs });

describe("sortSplatsFor", () => {
  it("does one update when Spark is idle, and returns once it has sorted for this camera", async () => {
    const spark = fakeSpark(0);
    await sortSplatsFor(spark, new THREE.Scene(), camAt(0, 1, 5), opts(spark));
    expect(spark.updates).toBe(1);
    expect(spark.sortedCenter.z).toBeCloseTo(5);
  });
  it("waits for a sort that is already running (it is for another view) without piling updates on it, then sorts for this camera", async () => {
    const spark = fakeSpark(3);
    await sortSplatsFor(spark, new THREE.Scene(), camAt(0, 1, 5), opts(spark));
    expect(spark.updatesWhileBusy).toBe(1); // the first update, which answered early
    expect(spark.sleeps).toBe(3);
    expect(spark.updates).toBe(2);
    expect(spark.sortedCenter.z).toBeCloseTo(5);
  });
  it("is not satisfied by a sort for another viewpoint", async () => {
    const spark = fakeSpark(0);
    await sortSplatsFor(spark, new THREE.Scene(), camAt(0, 1, 5), opts(spark));
    await sortSplatsFor(spark, new THREE.Scene(), camAt(5, 1, 0), opts(spark));
    expect(spark.sortedCenter.x).toBeCloseTo(5);
    expect(spark.updates).toBe(2);
  });
  it("does not look at the dirty flag: Spark sets it on every update and sorts again at once", async () => {
    const spark = fakeSpark(0);
    await sortSplatsFor(spark, new THREE.Scene(), camAt(0, 1, 5), opts(spark));
    expect(spark.sortDirty).toBe(true);
    expect(spark.updates).toBe(1);
  });
  it("gives up after the timeout and lets the frame be drawn rather than hang the export", async () => {
    const spark = fakeSpark(Infinity);
    let now = 0;
    await sortSplatsFor(spark, new THREE.Scene(), camAt(0, 1, 5), { timeoutMs: 100, now: () => now, sleep: async () => void (now += 40) });
    expect(spark.updates).toBeGreaterThanOrEqual(1);
    expect(spark.updates).toBeLessThan(5);
  });
});
