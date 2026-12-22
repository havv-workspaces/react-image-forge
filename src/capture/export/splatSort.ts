// Spark sorts its splats for one viewpoint at a time, in the background. `update()` asks for a sort and answers EARLY, without
// sorting, when a sort is already running (for the view the live viewer last had). A live viewer does not mind (the next
// frame catches up), but an export draws once per camera: the first frame of a big splat came out empty, drawn before any
// order existed. So each export frame waits until Spark has really sorted for this camera.
//
// While a sort runs we only wait: calling update() again each time (it regenerates the splats on the GPU) would slow the very
// sort we wait for. `sortedCenter/sortedDir` are written when a sort STARTS, so "for this camera and none running" means done;
// `sortDirty` is not looked at (every update() sets it again and Spark chains the next sort at once).
import type * as THREE from "three";
import type { SparkRenderer } from "@sparkjsdev/spark";

export type SortableSpark = Pick<SparkRenderer, "update" | "sorting" | "sortedCenter" | "sortedDir">;

export interface SortWaitOptions {
  /** Give up after this long and draw anyway (default 20 s). */
  timeoutMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export async function sortSplatsFor(spark: SortableSpark, scene: THREE.Scene, camera: THREE.Camera, opts: SortWaitOptions = {}): Promise<void> {
  const now = opts.now ?? (() => performance.now());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = now() + (opts.timeoutMs ?? 20_000);
  const pos = camera.position.clone();
  const dir = camera.position.clone();
  const sortedForThisCamera = () => {
    camera.getWorldPosition(pos);
    camera.getWorldDirection(dir);
    return pos.distanceTo(spark.sortedCenter) <= 0.001 && dir.dot(spark.sortedDir) >= 0.999;
  };
  for (;;) {
    await spark.update({ scene, camera });
    while (spark.sorting && now() < deadline) await sleep(16);
    if (!spark.sorting && sortedForThisCamera()) return;
    if (now() >= deadline) return;
  }
}
