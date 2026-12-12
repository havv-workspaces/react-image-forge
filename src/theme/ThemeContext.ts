import { createContext } from "react";
import type { AppTheme } from "./themes";

/** The scene in use, for the few components whose content (not only their style) depends on it: the big cat. */
export const ThemeContext = createContext<AppTheme>("notebook");
