import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { errorKey, overallProgress, STAGE_ORDER } from "./progress";
import { gridSizeFor } from "./capability";

describe("overallProgress", () => {
  it("runs from 0 at the start of the first step to 1 at the end of the last, and never goes back", () => {
    expect(overallProgress("decode", 0)).toBe(0);
    expect(overallProgress("mesh", 1)).toBeCloseTo(1, 10);
    let last = -1;
    for (const stage of STAGE_ORDER) for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const v = overallProgress(stage, f);
      expect(v).toBeGreaterThanOrEqual(last - 1e-12);
      last = v;
    }
  });
  it("ignores a fraction outside 0..1", () => {
    expect(overallProgress("grid", -5)).toBe(overallProgress("grid", 0));
    expect(overallProgress("grid", 7)).toBe(overallProgress("grid", 1));
  });
});

describe("errorKey", () => {
  const codes = ["no_webgpu", "no_subject", "empty_mesh", "gpu_lost", "model_unavailable", "model_corrupt", "ai_assets_missing", "too_large", "too_many_pixels", "unsupported", "worker_timeout", "worker_crashed", "ai_failed"];
  it("has an English and a Vietnamese message for every code the run can end with", () => {
    for (const lang of ["en", "vi"] as const) {
      const t = makeT(lang);
      for (const code of codes) {
        const key = errorKey(code);
        expect(t(key), `${lang} ${code}`).not.toBe(key);
      }
    }
  });
  it("uses the generic message for a code it does not know, never the code itself", () => {
    expect(errorKey("something_new")).toBe(errorKey("ai_failed"));
  });
});

describe("gridSizeFor", () => {
  it("builds the fine 192 grid on a capable device and the coarser 128 grid when the GPU only allows small buffers", () => {
    expect(gridSizeFor({ fast: "ready", reasons: [] })).toBe(192);
    expect(gridSizeFor({ fast: "limited", reasons: ["not_isolated"] })).toBe(192);
    expect(gridSizeFor({ fast: "limited", reasons: ["small_binding"] })).toBe(128);
  });
});
