import { businessDate } from "./businessTimeframe.ts";
import { activeLocale, tr } from "../i18n/translate.ts";

/**
 * Periods chosen in the calendar of every module, as business dates (Lubumbashi,
 * UTC+2) sent as from/to. The server turns them into exact instants with the
 * same helpers everywhere, so a "day" means the same range on every page.
 */
export type PeriodUnit = "day" | "week" | "month" | "year" | "all";

export interface PeriodRange {
  from: string;
  to: string;
}

/** `date`: any day of the chosen period; empty = today, whatever the day becomes. */
export interface PeriodSelection {
  unit: PeriodUnit;
  date: string;
}

/** Before the first record of the shop: the start of "Tout". */
const BEGINNING = "2000-01-01";

const DAY_MS = 24 * 60 * 60 * 1000;

export function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Monday-based week, as in the French calendar. */
export function weekStart(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return shiftDate(date, -((weekday + 6) % 7));
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The chosen period, ended today at the latest. Null: it has not started yet. */
export function periodRangeOf({ unit, date }: PeriodSelection, now: Date = new Date()): PeriodRange | null {
  const today = businessDate(now);
  const day = isDate(date) ? date : today;
  const until = (from: string, to: string) => (from > today ? null : { from, to: to > today ? today : to });
  switch (unit) {
    case "day": return until(day, day);
    case "week": return until(weekStart(day), shiftDate(weekStart(day), 6));
    case "month": return monthRange(day.slice(0, 7), now);
    case "year": return until(`${day.slice(0, 4)}-01-01`, `${day.slice(0, 4)}-12-31`);
    case "all": return { from: BEGINNING, to: today };
  }
}

/** The same kind of period, `step` periods before (−1) or after (+1). */
export function movePeriod({ unit, date }: PeriodSelection, step: number, now: Date = new Date()): PeriodSelection {
  const today = businessDate(now);
  const day = isDate(date) ? date : today;
  let moved = day;
  if (unit === "day") moved = shiftDate(day, step);
  else if (unit === "week") moved = shiftDate(weekStart(day), step * 7);
  else if (unit === "month") moved = `${shiftMonth(day.slice(0, 7), step)}-01`;
  else if (unit === "year") moved = `${Number(day.slice(0, 4)) + step}-01-01`;
  // Back on the current period: it follows the clock again.
  const current = periodRangeOf({ unit, date: "" }, now);
  const next = periodRangeOf({ unit, date: moved }, now);
  return { unit, date: next && current && next.from === current.from ? "" : moved };
}

export function shiftMonth(month: string, step: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + step, 1)).toISOString().slice(0, 7);
}

/** The days shown for a month: whole weeks, from Monday. */
export function calendarDays(month: string): string[] {
  const first = weekStart(`${month}-01`);
  const last = shiftDate(`${shiftMonth(month, 1)}-01`, -1);
  const days: string[] = [];
  for (let day = first; day <= last || days.length % 7; day = shiftDate(day, 1)) days.push(day);
  return days;
}

/** Current business month, "YYYY-MM". */
export function currentMonth(now: Date = new Date()): string {
  return businessDate(now).slice(0, 7);
}

/**
 * A month picked in the calendar ("YYYY-MM" from <input type="month">).
 * The first and last day come from the calendar itself (the Date API knows
 * that February has 28 or 29 days, April 30, …): nothing is assumed about the
 * length of a month. The current month stops at today; a future month is
 * refused (null).
 */
export function monthRange(month: string, now: Date = new Date()): PeriodRange | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return null;
  const first = new Date(Date.UTC(year, monthIndex, 1));
  // Day 0 of the next month = the last day of this month, as the calendar says.
  const last = new Date(Date.UTC(year, monthIndex + 1, 0));
  const from = first.toISOString().slice(0, 10);
  const to = last.toISOString().slice(0, 10);
  const today = businessDate(now);
  if (from > today) return null;
  return { from, to: to > today ? today : to };
}

export function periodQuery(range: PeriodRange): string {
  return new URLSearchParams({ from: range.from, to: range.to }).toString();
}

function formatBusinessDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(activeLocale(), {
    weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function describePeriod(range: PeriodRange): string {
  if (range.from === BEGINNING) return tr("period.allTime", "Depuis le début");
  if (range.from === range.to) return formatBusinessDate(range.from);
  return tr("period.range", "Du {{from}} au {{to}}", { from: formatBusinessDate(range.from), to: formatBusinessDate(range.to) });
}
