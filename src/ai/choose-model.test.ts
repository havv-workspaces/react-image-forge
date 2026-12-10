import { describe, expect, it } from "vitest";
import { chooseBackgroundModel } from "./choose-model";
import { BACKGROUND_MODELS, backgroundModelFor } from "./models";

describe("chooseBackgroundModel", () => {
  it("picks the 170 MB model only on a device that runs it on the GPU (WebGPU and JSPI)", () => {
    expect(chooseBackgroundModel({ webgpu: true, jspi: true, stored: null })).toBe("quality");
    expect(chooseBackgroundModel({ webgpu: true, jspi: false, stored: null })).toBe("fast");
    expect(chooseBackgroundModel({ webgpu: false, jspi: true, stored: null })).toBe("fast");
    expect(chooseBackgroundModel({ webgpu: false, jspi: false, stored: null })).toBe("fast");
  });
  it("lets an explicit choice win, even against the device default", () => {
    expect(chooseBackgroundModel({ webgpu: false, jspi: false, stored: "quality" })).toBe("quality");
    expect(chooseBackgroundModel({ webgpu: true, jspi: true, stored: "fast" })).toBe("fast");
  });
});

describe("the two background models", () => {
  it("are different models with the sizes users are shown before downloading", () => {
    expect(BACKGROUND_MODELS.quality.id).toBe("isnet-general-use");
    expect(BACKGROUND_MODELS.fast.id).toBe("u2netp");
    expect(BACKGROUND_MODELS.fast.bytes).toBe(4_574_861);
    expect(BACKGROUND_MODELS.quality.bytes).toBeGreaterThan(30 * BACKGROUND_MODELS.fast.bytes);
  });
  it("backgroundModelFor maps the name the page sends and refuses anything else with the quality model", () => {
    expect(backgroundModelFor("fast").id).toBe("u2netp");
    expect(backgroundModelFor("quality").id).toBe("isnet-general-use");
    for (const bad of [undefined, null, "", "x", 3, {}]) expect(backgroundModelFor(bad).id).toBe("isnet-general-use");
  });
});
