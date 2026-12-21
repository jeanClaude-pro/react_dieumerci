import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  getThemePreference,
  resolveColorScheme,
  setThemePreference,
  subscribeThemePreference,
  THEME_PREFERENCES,
  type ThemePreference,
} from "../../lib/systemTheme";

const ICONS = { system: Monitor, light: Sun, dark: Moon } as const;

/**
 * Appearance switch: Système (follows the device, default) · Clair · Sombre.
 * `compact` (collapsed sidebar rail): one button that cycles through the three.
 */
export default function ThemeToggle({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  const { t } = useTranslation();
  const preference = useSyncExternalStore(subscribeThemePreference, getThemePreference, () => "system" as ThemePreference);
  const label = (value: ThemePreference) => t(`theme.${value}`);

  if (compact) {
    const next = THEME_PREFERENCES[(THEME_PREFERENCES.indexOf(preference) + 1) % THEME_PREFERENCES.length];
    const Icon = ICONS[preference];
    const current = `${t("theme.label")} : ${label(preference)}`;
    return (
      <button type="button" className={`theme-toggle-compact ${className}`} onClick={() => setThemePreference(next)}
        aria-label={`${current}. ${t("theme.switchTo", { mode: label(next) })}`} title={current}>
        <Icon aria-hidden="true" />
      </button>
    );
  }

  return (
    <div className={`theme-toggle ${className}`} role="group" aria-label={t("theme.label")}
      title={preference === "system" ? t("theme.systemHint", { mode: label(resolveColorScheme()) }) : undefined}>
      {THEME_PREFERENCES.map((value) => {
        const Icon = ICONS[value];
        const active = preference === value;
        return (
          <button key={value} type="button" aria-pressed={active} className={active ? "is-active" : ""}
            onClick={() => { if (!active) setThemePreference(value); }} title={label(value)}>
            <Icon aria-hidden="true" />
            <span>{label(value)}</span>
          </button>
        );
      })}
    </div>
  );
}
