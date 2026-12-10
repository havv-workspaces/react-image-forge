import { describe, expect, it } from "vitest";
import { canvasSize, isBusy, jobsBusy, rowsBusy } from "./layer";

describe("canvasSize", () => {
  it("is the window in CSS pixels, never wider than 1280 (the picture is stretched by CSS: it sits under a veil)", () => {
    expect(canvasSize(375, 812)).toEqual({ w: 375, h: 812 });
    expect(canvasSize(1280, 720)).toEqual({ w: 1280, h: 720 });
    expect(canvasSize(2560, 1440)).toEqual({ w: 1280, h: 720 });
    expect(canvasSize(3840, 2160)).toEqual({ w: 1280, h: 720 });
  });
  it("never gives an empty or non-finite canvas", () => {
    for (const [w, h] of [[0, 0], [-5, 10], [Number.NaN, 400], [Number.POSITIVE_INFINITY, 400]] as const) {
      const s = canvasSize(w, h);
      expect(s.w).toBeGreaterThanOrEqual(1);
      expect(s.h).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(s.w) && Number.isFinite(s.h)).toBe(true);
    }
  });
});

describe("rowsBusy and jobsBusy (the two halves, so the page only passes a boolean down)", () => {
  it("each looks only at its own list", () => {
    expect(rowsBusy([{ status: "working" }])).toBe(true);
    expect(rowsBusy([{ status: "done" }])).toBe(false);
    expect(jobsBusy([{ status: "run" }])).toBe(true);
    expect(jobsBusy([{ status: "error" }])).toBe(false);
    expect(isBusy([{ status: "done" }], [{ status: "run" }])).toBe(true);
  });
});

describe("isBusy (heavy work is running: the motion slows down to leave the CPU to it)", () => {
  it("is true while a conversion is queued or running, or an AI job is live", () => {
    expect(isBusy([{ status: "queued" }], [])).toBe(true);
    expect(isBusy([{ status: "working" }], [])).toBe(true);
    for (const status of ["queued", "download", "run"]) expect(isBusy([], [{ status }])).toBe(true);
  });
  it("is false when everything is finished, failed or cancelled, and when there is nothing", () => {
    expect(isBusy([], [])).toBe(false);
    expect(isBusy([{ status: "done" }, { status: "error" }], [{ status: "done" }, { status: "error" }, { status: "cancelled" }])).toBe(false);
  });
});
