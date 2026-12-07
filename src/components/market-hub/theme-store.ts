export type Theme = "dark" | "light";

type ThemeListener = () => void;
const listeners = new Set<ThemeListener>();

function readStoredTheme(): Theme {
  if (typeof window === "undefined") {
    return "dark";
  }
  try {
    return window.localStorage.getItem("meridian-theme") === "light"
      ? "light"
      : "dark";
  } catch (error) {
    console.warn("Theme preference could not be read", error);
    return document.documentElement.dataset.theme === "light" ? "light" : "dark";
  }
}

export function getThemeSnapshot(): Theme {
  return readStoredTheme();
}

export function getServerThemeSnapshot(): Theme {
  return "dark";
}

export function subscribeTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  const theme = readStoredTheme();
  document.documentElement.dataset.theme = theme;
  listener();
  return () => listeners.delete(listener);
}

export function updateTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem("meridian-theme", theme);
  } catch (error) {
    console.warn("Theme preference could not be saved", error);
  }
  listeners.forEach((listener) => listener());
}
