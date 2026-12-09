import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "public", "tt-policy.js"), "utf8");
const LOCATION = { href: "https://forge.example/app/", origin: "https://forge.example" };

type Rules = { createScriptURL: (u: string) => string; createHTML: (s: string) => string; createScript: (s: string) => string };

function load() {
  const policies: Record<string, Rules> = {};
  const trustedTypes = { createPolicy: (name: string, rules: Rules) => ((policies[name] = rules), rules) };
  new Function("trustedTypes", "location", src)(trustedTypes, LOCATION);
  return policies;
}

describe("tt-policy.js", () => {
  it("registers only the default policy", () => {
    expect(Object.keys(load())).toEqual(["default"]);
  });
  it("lets same-origin script URLs through unchanged", () => {
    const { default: p } = load();
    expect(p!.createScriptURL("/assets/forge.worker-abc.js")).toBe("/assets/forge.worker-abc.js");
    expect(p!.createScriptURL("https://forge.example/assets/x.js")).toBe("https://forge.example/assets/x.js");
  });
  it("lets blob URLs minted by this origin through (bundler-made workers)", () => {
    const { default: p } = load();
    expect(p!.createScriptURL("blob:https://forge.example/0b1c")).toBe("blob:https://forge.example/0b1c");
  });
  it("blocks other origins, including blob and data URLs from elsewhere", () => {
    const { default: p } = load();
    expect(() => p!.createScriptURL("https://evil.example/x.js")).toThrow(/blocked/i);
    expect(() => p!.createScriptURL("blob:https://evil.example/0b1c")).toThrow(/blocked/i);
    expect(() => p!.createScriptURL("data:text/javascript,alert(1)")).toThrow(/blocked/i);
    expect(() => p!.createScriptURL("javascript:alert(1)")).toThrow(/blocked/i);
  });
  it("blocks every HTML and script string sink", () => {
    const { default: p } = load();
    expect(() => p!.createHTML("<b>x</b>")).toThrow(/blocked/i);
    expect(() => p!.createScript("1+1")).toThrow(/blocked/i);
  });
  it("does nothing in browsers without Trusted Types", () => {
    expect(() => new Function("trustedTypes", "location", src)(undefined, LOCATION)).not.toThrow();
  });
});
