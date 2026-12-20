import { describe, expect, it } from "vitest";
import { candidateTimes, chooseFrames, planWindows, targetFrameCount, VIDEO_LIMITS, type Candidate } from "./frames";

const hash = (...bytes: number[]) => Uint8Array.from([...bytes, 0, 0, 0, 0, 0, 0, 0, 0].slice(0, 8));
/** A candidate in window `w` with its own picture (hash) unless told otherwise. */
const cand = (w: number, time: number, sharpness: number, h = hash(w * 37 + 1, w * 91 + 5, w * 13 + 7, w * 53 + 3)): Candidate => ({ window: w, time, sharpness, hash: h });

describe("targetFrameCount", () => {
  it("aims for about 6 frames a second (spike S4: 72 frames of a 12 s orbit all got a pose, 29 did not), between 30 and 100", () => {
    expect(targetFrameCount(3)).toBe(30);
    expect(targetFrameCount(8)).toBe(48);
    expect(targetFrameCount(12)).toBe(72);
    expect(targetFrameCount(16)).toBe(96);
    expect(targetFrameCount(20)).toBe(100);
    expect(targetFrameCount(180)).toBe(100);
  });
  it("refuses a video that is too short to walk around an object, or too long to hold", () => {
    expect(() => targetFrameCount(VIDEO_LIMITS.minSeconds - 0.1)).toThrow("video_too_short");
    expect(() => targetFrameCount(VIDEO_LIMITS.maxSeconds + 1)).toThrow("video_too_long");
    expect(() => targetFrameCount(Infinity)).toThrow("video_unreadable");
    expect(() => targetFrameCount(NaN)).toThrow("video_unreadable");
  });
});

describe("planWindows", () => {
  it("cuts the video, minus a short trim at both ends, into equal back-to-back windows", () => {
    const w = planWindows(10, 5);
    expect(w).toHaveLength(5);
    expect(w[0]!.start).toBeCloseTo(VIDEO_LIMITS.edgeTrimSeconds);
    expect(w.at(-1)!.end).toBeCloseTo(10 - VIDEO_LIMITS.edgeTrimSeconds);
    for (let i = 1; i < w.length; i++) expect(w[i]!.start).toBeCloseTo(w[i - 1]!.end);
    const sizes = w.map((x) => x.end - x.start);
    for (const s of sizes) expect(s).toBeCloseTo(sizes[0]!);
  });
});

describe("candidateTimes", () => {
  it("samples the middle of equal slots, so the first and last frame of a window are not picked", () => {
    expect(candidateTimes({ start: 0, end: 3 }, 3)).toEqual([0.5, 1.5, 2.5]);
    expect(candidateTimes({ start: 2, end: 4 }, 1)).toEqual([3]);
  });
});

describe("chooseFrames", () => {
  it("keeps the sharpest candidate of each window, in time order", () => {
    const r = chooseFrames([cand(1, 3, 0.9), cand(0, 0.5, 0.6), cand(0, 1.5, 1.0), cand(1, 4, 0.5), cand(2, 6, 0.8)]);
    expect(r.kept.map((c) => c.time)).toEqual([1.5, 3, 6]);
    expect(r.droppedBlur).toBe(0);
    expect(r.droppedDuplicate).toBe(0);
  });

  it("drops a stretch where even the best frame is much softer than the rest of the video (hand shake, refocus)", () => {
    const r = chooseFrames([cand(0, 1, 1.0), cand(1, 3, 0.2), cand(2, 5, 1.1), cand(3, 7, 0.9)]);
    expect(r.kept.map((c) => c.window)).toEqual([0, 2, 3]);
    expect(r.droppedBlur).toBe(1);
  });

  it("drops a frame that shows the same picture as the one before it (the camera paused), keeping the sharper of the two", () => {
    const same = hash(10, 20, 30, 40);
    const r = chooseFrames([cand(0, 1, 0.8, same), cand(1, 3, 1.0, hash(10, 20, 30, 41)), cand(2, 5, 0.9)]);
    expect(r.kept.map((c) => c.window)).toEqual([1, 2]);
    expect(r.droppedDuplicate).toBe(1);
  });

  it("copes with no candidates and with a single window", () => {
    expect(chooseFrames([])).toEqual({ kept: [], droppedBlur: 0, droppedDuplicate: 0 });
    expect(chooseFrames([cand(0, 1, 0.5)]).kept).toHaveLength(1);
  });

  it("never judges blur from windows that have no usable sharpness", () => {
    const r = chooseFrames([cand(0, 1, 0), cand(1, 3, 0), cand(2, 5, 0)]);
    expect(r.kept).toHaveLength(3);
    expect(r.droppedBlur).toBe(0);
  });
});

import { frameWarnings } from "./frames";

describe("short videos", () => {
  it("accepts a video of 3 s or more and refuses anything shorter", () => {
    expect(VIDEO_LIMITS.minSeconds).toBe(3);
    expect(targetFrameCount(3)).toBe(30);
    expect(() => targetFrameCount(2.9)).toThrow("video_too_short");
  });
});

describe("frameWarnings", () => {
  it("warns about a short video (under 15 s) even when the frames are fine", () => {
    expect(frameWarnings({ durationSec: 7, kept: 30 })).toEqual(["short_video"]);
    expect(frameWarnings({ durationSec: 8, kept: 30 })).toEqual([]);
    expect(frameWarnings({ durationSec: 40, kept: 80 })).toEqual([]);
  });
  it("warns when too few frames are left to reconstruct from (under 20)", () => {
    expect(frameWarnings({ durationSec: 40, kept: 19 })).toEqual(["few_frames"]);
    expect(frameWarnings({ durationSec: 40, kept: 20 })).toEqual([]);
    expect(frameWarnings({ durationSec: 4, kept: 7 })).toEqual(["short_video", "few_frames"]);
  });
});
