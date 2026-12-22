import { describe, expect, it } from "vitest";
import { judgePoses, overallTrainProgress, TRAIN_PRESETS } from "./trainPlan";

describe("TRAIN_PRESETS", () => {
  it("draft is the 8,000 iterations measured in spike S4 (26 s), high is 30,000", () => {
    expect(TRAIN_PRESETS.draft.maxIters).toBe(8000);
    expect(TRAIN_PRESETS.high.maxIters).toBe(30000);
  });
});

describe("overallTrainProgress", () => {
  it("moves from 0 to 1 over decode, camera solve, seed and training, never backwards", () => {
    const steps = [
      overallTrainProgress({ stage: "decode", done: 0, total: 70 }),
      overallTrainProgress({ stage: "decode", done: 70, total: 70 }),
      overallTrainProgress({ stage: "match", done: 5, total: 10 }),
      overallTrainProgress({ stage: "solved", done: 1, total: 1 }),
      overallTrainProgress({ stage: "seed", done: 1, total: 1 }),
      overallTrainProgress({ stage: "train", done: 4000, total: 8000 }),
      overallTrainProgress({ stage: "train", done: 8000, total: 8000 }),
    ];
    expect(steps[0]).toBe(0);
    expect(steps.at(-1)).toBeCloseTo(1);
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeGreaterThanOrEqual(steps[i - 1]!);
  });
  it("treats any stage of the camera solve it does not know by name as part of the solve", () => {
    const early = overallTrainProgress({ stage: "something-new", done: 0, total: 10 });
    const late = overallTrainProgress({ stage: "something-new", done: 10, total: 10 });
    expect(late).toBeGreaterThan(early);
    expect(late).toBeLessThan(overallTrainProgress({ stage: "seed", done: 1, total: 1 }));
  });
  it("stays within 0..1 for odd numbers", () => {
    for (const e of [{ stage: "train", done: 99999, total: 8000 }, { stage: "train", done: -3, total: 0 }, { stage: "decode", done: NaN, total: 5 }]) {
      const p = overallTrainProgress(e);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });
});

describe("judgePoses", () => {
  it("accepts a solve where nine in ten frames found their camera (the bar of spike S4)", () => {
    expect(judgePoses(72, 72)).toBe("ok");
    expect(judgePoses(65, 72)).toBe("ok"); // 90.3 %
  });
  it("warns, but goes on, when fewer than 90 % did", () => {
    expect(judgePoses(64, 72)).toBe("few_poses");
    expect(judgePoses(25, 72)).toBe("few_poses");
  });
  it("gives up when there are under 8 usable cameras: a ring of views is impossible", () => {
    expect(judgePoses(7, 72)).toBe("no_poses");
    expect(judgePoses(0, 72)).toBe("no_poses");
  });
  it("refuses nonsense counts", () => {
    expect(judgePoses(5, 3)).toBe("no_poses");
    expect(judgePoses(NaN, 10)).toBe("no_poses");
  });
});
