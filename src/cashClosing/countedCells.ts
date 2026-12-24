import type { TFunction } from "i18next";
import { formatUSD } from "../i18n/format";
import type { CountedCash } from "./api";
import { signedUSD } from "./format";
import type { Outcome } from "./logic";

export const outcomeOf = (gap: number): Outcome => (gap < 0 ? "shortage" : gap > 0 ? "surplus" : "balanced");

/** Same figures for the PDF report; empty when nothing was counted. */
export function countedCashCells(t: TFunction, counted: CountedCash | null) {
  if (!counted?.totals.days) return [];
  const { totals, days } = counted;
  const note = t("reports.cash.daysCounted", { count: totals.days });
  const gap = { label: t("reports.cash.gap"), value: signedUSD(totals.gapUSD).replace("−", "-"), note: t(`cashClosing.outcome.${outcomeOf(totals.gapUSD)}`) };
  const day = counted.from === counted.to ? days[0] : null;
  return day
    ? [{ label: t("reports.cash.expected"), value: formatUSD(day.expectedUSD), note }, { label: t("reports.cash.counted"), value: formatUSD(day.countedUSD), note: day.declaredByName }, gap]
    : [{ label: t("reports.cash.shortages"), value: signedUSD(totals.shortageUSD).replace("−", "-"), note }, { label: t("reports.cash.surpluses"), value: signedUSD(totals.surplusUSD), note }, gap];
}
