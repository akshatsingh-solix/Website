// Admin day/night theme. The scope classes go on <html> (not a wrapper div)
// so dialogs, drawers and the command palette, which portal to <body>,
// follow the same theme. Removed again when the admin unmounts.
import { createContext, useCallback, useContext, useEffect, useState } from "react";

// Day is the default: a navy stage with a light sheet. (A new key, so everyone starts on it.)
const KEY = "markhub_theme";
const ThemeContext = createContext({ theme: "light", toggle: () => {} });

const readTheme = () => {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
};

export const AdminThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(readTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("admin-ui");
    root.classList.toggle("dark", theme === "dark");
    return () => root.classList.remove("admin-ui", "dark");
  }, [theme]);

  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* private mode: theme still switches for this visit */
      }
      return next;
    });
  }, []);

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>;
};

export const useAdminTheme = () => useContext(ThemeContext);

/** Chart ink for the navy stage, which looks the same in both themes. */
export const STAGE_INK = { ink: "#a3b3c8", grid: "rgba(163,179,200,0.16)", cursor: "rgba(214,226,242,0.4)", ring: "#0d192d" };

// Chart ink that reads on either ground; recharts takes literal colors.
export const useChartInk = () => {
  const { theme } = useAdminTheme();
  return theme === "dark"
    ? STAGE_INK
    : { ink: "#4a5a70", grid: "rgba(16,28,48,0.08)", cursor: "rgba(16,28,48,0.3)", ring: "#ffffff" };
};
