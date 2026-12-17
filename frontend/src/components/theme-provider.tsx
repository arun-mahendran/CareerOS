import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

const STORAGE_KEY = "careeros-theme";
const ThemeContext = createContext<{
  theme: Theme;
  preference: ThemePreference;
  setTheme: (preference: ThemePreference) => void;
} | null>(null);

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "dark" || stored === "system" || stored === "light" ? stored : "light";
  } catch {
    return "light";
  }
}

function resolveTheme(preference: ThemePreference, systemPrefersDark = false): Theme {
  return preference === "system" ? (systemPrefersDark ? "dark" : "light") : preference;
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

// Runs before first paint; an unset preference intentionally defaults to light.
export const THEME_INIT_SCRIPT = `(function(){var d=false;try{var t=localStorage.getItem('${STORAGE_KEY}');d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches)}catch(e){}document.documentElement.classList.toggle('dark',d)})()`;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, updateTheme] = useState<Theme>("light");
  const [preference, updatePreference] = useState<ThemePreference>("light");

  useEffect(() => {
    const sync = () => {
      const nextPreference = readPreference();
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      const nextTheme = resolveTheme(nextPreference, media.matches);
      updatePreference(nextPreference);
      updateTheme(nextTheme);
      applyTheme(nextTheme);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STORAGE_KEY) sync();
    };

    sync();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (preference !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncSystemTheme = () => {
      const nextTheme = resolveTheme("system", media.matches);
      updateTheme(nextTheme);
      applyTheme(nextTheme);
    };

    syncSystemTheme();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", syncSystemTheme);
      return () => media.removeEventListener("change", syncSystemTheme);
    }

    media.addListener(syncSystemTheme);
    return () => media.removeListener(syncSystemTheme);
  }, [preference]);

  const setTheme = (nextPreference: ThemePreference) => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const nextTheme = resolveTheme(nextPreference, media.matches);
    updatePreference(nextPreference);
    updateTheme(nextTheme);
    applyTheme(nextTheme);
    try {
      localStorage.setItem(STORAGE_KEY, nextPreference);
    } catch {
      /* Theme still works without persistence. */
    }
  };

  return (
    <ThemeContext.Provider value={{ theme, preference, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme requires ThemeProvider");
  return context;
}
