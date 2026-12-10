export const THEMES = ["light", "dark", "neutral"] as const;
export type AppTheme = (typeof THEMES)[number];

/** `light` = Wheatfield, `dark` = Starry Night, `neutral` = Cafe Terrace: only light and dark follow the system. */
export const systemTheme = (systemDark: boolean): AppTheme => (systemDark ? "dark" : "light");
