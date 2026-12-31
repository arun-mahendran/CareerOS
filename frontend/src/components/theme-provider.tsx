import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

const STORAGE_KEY = "careeros-theme";
const LIGHT_THEME_COLOR = "#f8f9fc";
const DARK_THEME_COLOR = "#15171c";

function updateThemeColor(theme: Theme) {
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute(
    "content",
    theme === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR,
  );
}

const ThemeContext = createContext<{
  theme: Theme;
  preference: ThemePreference;
  setTheme: (preference: ThemePreference) => void;
} | null>(null);

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "dark" || stored === "light" || stored === "system" ? stored : "system";
  } catch {
    return "system";
  }
}

function resolveTheme(preference: ThemePreference, systemPrefersDark = false): Theme {
  return preference === "system" ? (systemPrefersDark ? "dark" : "light") : preference;
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  updateThemeColor(theme);
}

// Runs before first paint; an unset preference follows the operating system.
export const THEME_INIT_SCRIPT = `(function(){var d=false;try{var t=localStorage.getItem('${STORAGE_KEY}');d=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches)}catch(e){try{d=matchMedia('(prefers-color-scheme: dark)').matches}catch(e2){}}document.documentElement.classList.toggle('dark',d);var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',d?'${DARK_THEME_COLOR}':'${LIGHT_THEME_COLOR}')})()`;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, updateTheme] = useState<Theme>("light");
  const [preference, updatePreference] = useState<ThemePreference>("system");
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    const sync = () => {
      const nextPreference = readPreference();
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      const nextTheme = resolveTheme(nextPreference, media.matches);
      updatePreference(nextPreference);
      updateTheme(nextTheme);
      applyTheme(nextTheme);
      setInitialized(true);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STORAGE_KEY) sync();
    };

    sync();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!initialized || preference !== "system") return;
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
  }, [initialized, preference]);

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
