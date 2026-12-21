/**
 * Light / dark appearance.
 *
 * By default the app follows the device ("Système"): it changes live when the
 * phone or computer switches between light and dark, with no reload. The user
 * may instead pin "Clair" or "Sombre" on this device; the choice is stored
 * locally (it is a display preference, not account data) and shared by the
 * open tabs. CSS owns the palette; this module only sets
 * `<html data-color-scheme>`, the native `color-scheme` and the browser /
 * installed-app chrome colour.
 */
const DARK_QUERY = "(prefers-color-scheme: dark)";
const THEME_COLORS = {
  light: "#f5f7f4",
  dark: "#0d1511",
} as const;

export const THEME_STORAGE_KEY = "ui.theme";
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;

export type SystemColorScheme = keyof typeof THEME_COLORS;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

const listeners = new Set<() => void>();
let preference: ThemePreference = readStoredPreference();

function isPreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

function readStoredPreference(): ThemePreference {
  try {
    const value = typeof localStorage !== "undefined" ? localStorage.getItem(THEME_STORAGE_KEY) : null;
    return isPreference(value) ? value : "system";
  } catch {
    return "system";
  }
}

function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

/** The scheme actually shown for a preference. */
export function resolveColorScheme(value: ThemePreference = preference, systemDark = systemPrefersDark()): SystemColorScheme {
  if (value === "light" || value === "dark") return value;
  return systemDark ? "dark" : "light";
}

function applyColorScheme(scheme: SystemColorScheme): void {
  const root = document.documentElement;
  root.dataset.colorScheme = scheme;
  root.dataset.themePreference = preference;
  root.style.colorScheme = scheme;
  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
  themeMeta?.setAttribute("content", THEME_COLORS[scheme]);
}

function notify() {
  for (const listener of listeners) listener();
}

export function getThemePreference(): ThemePreference {
  return preference;
}

/** Changes the appearance on this device immediately (all open tabs follow). */
export function setThemePreference(next: ThemePreference): void {
  if (!isPreference(next)) return;
  preference = next;
  try {
    if (next === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    /* display preference only */
  }
  applyColorScheme(resolveColorScheme(next));
  notify();
}

export function subscribeThemePreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function installSystemTheme(): () => void {
  preference = readStoredPreference();
  const media = window.matchMedia(DARK_QUERY);
  const sync = (event?: MediaQueryListEvent) => {
    // A pinned light/dark choice ignores the device; "Système" follows it live.
    applyColorScheme(resolveColorScheme(preference, event?.matches ?? media.matches));
    notify();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    preference = readStoredPreference();
    sync();
  };

  sync();
  media.addEventListener("change", sync);
  window.addEventListener("storage", onStorage);
  return () => {
    media.removeEventListener("change", sync);
    window.removeEventListener("storage", onStorage);
  };
}
