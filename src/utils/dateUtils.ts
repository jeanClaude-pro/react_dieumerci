/**
 * GMT+2 (Central Africa Time) display utilities.
 * Use these functions for ALL visible date/time rendering in the UI.
 * Do NOT use these for business logic, API params, or stored values.
 */

// UTC+2, no DST — official business timezone for Lubumbashi.
const GMT2_TZ = "Africa/Lubumbashi";

// Display locale follows the interface language (FR default).
import { activeLocale } from "../i18n/translate";

/** Short date: "12 janv. 2025" */
export const formatDateGMT2 = (input: string | Date | null | undefined): string => {
  if (!input) return '—';
  try {
    const date = input instanceof Date ? input : new Date(input);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat(activeLocale(), {
      timeZone: GMT2_TZ,
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return '—';
  }
};

/** Date + time: "12 janv. 2025 à 14:30" */
export const formatDateTimeGMT2 = (input: string | Date | null | undefined): string => {
  if (!input) return '—';
  try {
    const date = input instanceof Date ? input : new Date(input);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat(activeLocale(), {
      timeZone: GMT2_TZ,
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return '—';
  }
};

/** Time only: "14:30" */
export const formatTimeGMT2 = (date: Date): string => {
  return date.toLocaleTimeString(activeLocale(), {
    timeZone: GMT2_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

/** Full day label: "lundi 12 janvier" */
export const formatDayGMT2 = (date: Date): string => {
  return date.toLocaleDateString(activeLocale(), {
    timeZone: GMT2_TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
};

/**
 * Current date/time as a locale string for receipts/prints.
 * Returns: "12/01/2025 14:30"
 */
export const formatNowGMT2 = (): string => formatReceiptDateGMT2(new Date());

/** Same, for the moment the server recorded: the clock of a till may be wrong. */
export const formatReceiptDateGMT2 = (value: string | Date | undefined): string => {
  const date = value ? new Date(value) : new Date();
  return new Intl.DateTimeFormat(activeLocale(), {
    timeZone: GMT2_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(Number.isNaN(date.getTime()) ? new Date() : date);
};

/** Month name from index (0–11): "janvier" */
export const formatMonthNameGMT2 = (monthIndex: number): string => {
  return new Intl.DateTimeFormat(activeLocale(), {
    timeZone: GMT2_TZ,
    month: 'long',
  }).format(new Date(2000, monthIndex, 15));
};
