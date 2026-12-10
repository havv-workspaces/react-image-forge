import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { initialTheme, migrateTheme, systemTheme, THEMES, THEME_COLOURS } from "./themes";
import { parsePalette } from "@workspaces/shared";

describe("themes", () => {
  it("are the four scenes, in the order of the switch", () => {
    expect([...THEMES]).toEqual(["notebook", "workshop", "starry", "terminal"]);
  });
  it("the first visit follows the system: dark -> Starry night, light -> Notebook", () => {
    expect(systemTheme(true)).toBe("starry");
    expect(systemTheme(false)).toBe("notebook");
  });
  it("the three old names open the matching scene, new names stay, anything else is nothing", () => {
    expect(migrateTheme("light")).toBe("notebook");
    expect(migrateTheme("dark")).toBe("starry");
    expect(migrateTheme("neutral")).toBe("workshop");
    for (const t of THEMES) expect(migrateTheme(t)).toBe(t);
    for (const bad of [null, "", "banana", "Light", "__proto__", "constructor", "toString"]) expect(migrateTheme(bad)).toBeNull();
  });
  it("React opens the same scene as the pre-paint script: a stored old name wins over the system scheme", () => {
    expect(initialTheme("neutral", true)).toBe("workshop");
    expect(initialTheme("light", true)).toBe("notebook");
    expect(initialTheme(null, true)).toBe("starry");
    expect(initialTheme("banana", false)).toBe("notebook");
  });
  it("the colour of the browser bar of each theme is the page colour (--bg) of its palette", () => {
    const palettes = fs.readFileSync("src/theme/palettes.css", "utf8");
    for (const t of THEMES) expect(THEME_COLOURS[t], t).toBe(parsePalette("", palettes, t).bg);
  });
});
