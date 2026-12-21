/**
 * Keep the installed PWA and the document in lockstep with the device theme.
 * CSS handles the actual palette; this tiny bridge updates browser chrome and
 * gives component/utility overrides a stable selector without storing a user
 * preference that could disagree with the phone.
 */
const DARK_QUERY = "(prefers-color-scheme: dark)";
const THEME_COLORS = {
  light: "#f5f7f4",
  dark: "#0d1511",
} as const;

export type SystemColorScheme = keyof typeof THEME_COLORS;

function applySystemColorScheme(dark: boolean): void {
  const scheme: SystemColorScheme = dark ? "dark" : "light";
  document.documentElement.dataset.colorScheme = scheme;
  document.documentElement.style.colorScheme = scheme;

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
  themeMeta?.setAttribute("content", THEME_COLORS[scheme]);
}

export function installSystemTheme(): () => void {
  const media = window.matchMedia(DARK_QUERY);
  const sync = (event?: MediaQueryListEvent) => applySystemColorScheme(event?.matches ?? media.matches);

  sync();
  media.addEventListener("change", sync);
  return () => media.removeEventListener("change", sync);
}

