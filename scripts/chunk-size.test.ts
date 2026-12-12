import { describe, expect, it } from "vitest";
import { overBudget, sceneChunkNames } from "./chunk-size.mjs";

describe("scene chunk budget", () => {
  it("finds the four scene chunks by name among the built assets", () => {
    const files = ["index-abc.js", "notebook-D93Pofzm.js", "starry-BnTQ0PRO.js", "terminal-DlfZ7VsX.js", "workshop-BVzWrhG9.js", "index-abc.css", "notebook-xyz.css", "sw-registration-1.js"];
    expect(sceneChunkNames(files)).toEqual(["notebook-D93Pofzm.js", "workshop-BVzWrhG9.js", "starry-BnTQ0PRO.js", "terminal-DlfZ7VsX.js"]); // in the order of the scenes
  });
  it("names the chunks over the limit, and none when all fit", () => {
    expect(overBudget({ "a.js": 7000, "b.js": 9000 }, 8192)).toEqual(["b.js"]);
    expect(overBudget({ "a.js": 8192 }, 8192)).toEqual([]);
    expect(overBudget({}, 8192)).toEqual([]);
  });
});
