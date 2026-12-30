import { initialPeriodSelection, type PeriodSelection } from "../hooks/usePeriodRange";

const param = (name: string) => new URLSearchParams(window.location.search).get(name) ?? "";

/** /sales?date=2026-12-22 (link from a cash closing or a receipt search) opens that day. */
export function linkedPeriod(): PeriodSelection {
  const date = param("date");
  const today = initialPeriodSelection("today");
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? { ...today, preset: "custom", custom: { from: date, to: date } } : today;
}

/** …and ?search= fills the search field. */
export const linkedSearch = () => param("search").slice(0, 100);
