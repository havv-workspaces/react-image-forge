// The real models.lock, checked against the shared fetcher.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
// @ts-expect-error plain ESM script without types
import { enabledFeatures, parseModelsLock, selectModels } from "@workspaces/shared/tools/fetch-models.mjs";

const read = () => parseModelsLock(fs.readFileSync("models.lock", "utf8"), ["capture"]);

describe("models.lock", () => {
  it("reads the real models.lock", () => {
    expect(read().models.map((m: { id: string }) => m.id)).toEqual(["isnet-general-use", "realesr-general-x4v3", "u2netp", "lama", "line-pen", "line-sketch", "line-contour", "portrait", "painter", "ddcolor-tiny", "triposr-triplane", "triposr-triplane-data", "triposr-decoder"]);
  });
  it("the real models.lock keeps every model the converter needs outside the flag", () => {
    const real = read();
    const ids = (env: Record<string, string>) => selectModels(real, enabledFeatures(["capture=VITE_CAPTURE"], env)).map((m: { id: string }) => m.id);
    const base = ids({});
    expect(base).toEqual(expect.arrayContaining(["isnet-general-use", "u2netp", "realesr-general-x4v3", "lama", "line-pen", "line-sketch", "line-contour", "portrait", "painter", "ddcolor-tiny"]));
    expect(base.some((id: string) => id.startsWith("triposr"))).toBe(false);
    expect(ids({ VITE_CAPTURE: "1" })).toEqual(expect.arrayContaining(["triposr-triplane", "triposr-triplane-data", "triposr-decoder"]));
  });
});
