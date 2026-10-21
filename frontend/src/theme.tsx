import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import lightIcon from "./assets/piksy-mark.svg";
import darkIcon from "./assets/piksy-mark-dark.svg";

export type Theme = "light" | "dark";
const storageKey = "piksy:theme";
const brandIcons = {
  light: lightIcon,
  dark: darkIcon,
};
const validTheme = (value: unknown): value is Theme =>
  value === "light" || value === "dark";

function savedTheme(): Theme {
  try {
    const value = localStorage.getItem(storageKey);
    return validTheme(value) ? value : "light";
  } catch {
    return "light";
  }
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('link[rel="icon"]')
    ?.setAttribute("href", brandIcons[theme]);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#0B1025" : "#FAF6ED");
}

const Context = createContext<{
  theme: Theme;
  setTheme: (theme: Theme) => void;
}>({ theme: "light", setTheme: () => {} });

export function ThemeProvider({
  children,
  deferPreferences = false,
}: {
  children: ReactNode;
  deferPreferences?: boolean;
}) {
  const [theme, updateTheme] = useState<Theme>(() =>
    deferPreferences ? "light" : savedTheme(),
  );
  useEffect(() => {
    if (deferPreferences) updateTheme(savedTheme());
  }, [deferPreferences]);
  const setTheme = (value: Theme) => {
    updateTheme(value);
    applyTheme(value);
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      // Keep the current selection in memory when browser storage is unavailable.
    }
  };
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (
        event.storageArea === localStorage &&
        (event.key === storageKey || event.key === null)
      ) {
        const value = savedTheme();
        updateTheme(value);
        applyTheme(value);
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  return (
    <Context.Provider value={{ theme, setTheme }}>{children}</Context.Provider>
  );
}

export const useTheme = () => useContext(Context);
