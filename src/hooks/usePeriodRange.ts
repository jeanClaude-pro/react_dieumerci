import { useMemo } from "react";
import { periodRangeOf, type PeriodRange, type PeriodSelection, type PeriodUnit } from "../utils/dashboardPeriod";

export type { PeriodSelection } from "../utils/dashboardPeriod";

/** Every module opens on the current day. */
export const initialPeriodSelection = (unit: PeriodUnit = "day"): PeriodSelection => ({ unit, date: "" });

/** The selected range, or null when it has not started. `tick` re-evaluates "today". */
export function usePeriodRange({ unit, date }: PeriodSelection, tick = 0): PeriodRange | null {
  const range = useMemo(() => { void tick; return periodRangeOf({ unit, date }); }, [unit, date, tick]);
  // The same dates keep the same object: a refresh never looks like another period.
  const key = range ? `${range.from}|${range.to}` : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => range, [key]);
}
