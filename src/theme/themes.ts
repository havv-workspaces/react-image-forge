/** The four scenes, in the order of the switch. */
export const THEMES = ["notebook", "workshop", "starry", "terminal"] as const;
export type AppTheme = (typeof THEMES)[number];

/** `--bg` of each theme, for the browser bar; public/theme-init.js carries the same table and a test keeps them equal. */
export const THEME_COLOURS: Record<AppTheme, string> = {
  notebook: "#f3f2ee",
  workshop: "#2a2d31",
  starry: "#0b1733",
  terminal: "#04100a",
};

/** First visit: a dark system gets the Starry night, a light one the Notebook. */
export const systemTheme = (systemDark: boolean): AppTheme => (systemDark ? "starry" : "notebook");

/** The theme a page opens with when no current name is stored: an old stored name as its scene, else the system's. */
export const initialTheme = (stored: string | null, systemDark: boolean): AppTheme => migrateTheme(stored) ?? systemTheme(systemDark);

/** What earlier versions stored (light, dark, neutral) mapped to the scene that replaced it. */
const LEGACY: Readonly<Record<string, AppTheme>> = Object.freeze({ light: "notebook", dark: "starry", neutral: "workshop" });

/** A stored theme name as a current theme: current names stay, old names are mapped, anything else is null. */
export function migrateTheme(stored: string | null): AppTheme | null {
  if (stored === null) return null;
  if ((THEMES as readonly string[]).includes(stored)) return stored as AppTheme;
  return Object.prototype.hasOwnProperty.call(LEGACY, stored) ? LEGACY[stored]! : null;
}
