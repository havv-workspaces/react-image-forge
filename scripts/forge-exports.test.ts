import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { missingExports, REQUIRED_WASM_EXPORTS } from "./forge-exports.mjs";

describe("missingExports", () => {
  const dts = "export function applyMask(a: number): void;\nexport class Stitcher {}\nexport function tilePlan(): void;\nexport default function init(): void;";
  it("names every required export the package does not declare", () => {
    expect(missingExports(dts, ["applyMask", "tilePlan", "Stitcher", "prepareRgba"])).toEqual(["prepareRgba"]);
  });
  it("finds functions, classes and constants, and nothing is missing from a complete package", () => {
    expect(missingExports(dts + "\nexport const X: number;", ["applyMask", "Stitcher", "X"])).toEqual([]);
  });
  it("does not mistake a longer name or a comment for the export", () => {
    expect(missingExports("export function applyMaskFast(): void;\n// export function tilePlan(): void;", ["applyMask", "tilePlan"])).toEqual(["applyMask", "tilePlan"]);
  });
});

describe("the pinned wasm package", () => {
  it("has every export this app calls (otherwise the AI features fail at run time: release the Rust repo and pin it, see docs/deploy.md)", () => {
    const dts = fs.readFileSync("vendor/wasm/image_forge_wasm.d.ts", "utf8");
    expect(missingExports(dts, REQUIRED_WASM_EXPORTS), `forge.version ${fs.readFileSync("forge.version", "utf8").trim()} lacks these exports`).toEqual([]);
  });
});
