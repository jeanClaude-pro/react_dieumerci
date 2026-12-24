/**
 * Typing helpers of a cash declaration. The server
 * recomputes everything from the counted amount alone, in dollars.
 */
export const MAX_USD = 5_000_000;

export type Outcome = "balanced" | "shortage" | "surplus";
export type ClosingStatus = "draft" | "submitted" | "validated" | "rejected";
export type CarryForwardStatus = "none" | "eligible" | "carried_forward" | "withdrawn";

/** "4 200" and "2500,50" as people write them; null when not a valid amount. */
export function parseCash(text: string): number | null {
  const value = text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(value)) return null;
  const amount = Number(value);
  return amount <= MAX_USD ? amount : null;
}

/** "12500" shown as "12 500", easier to check before sending. parseCash reads both. */
export function groupCash(text: string): string {
  const match = /^(\d+)([.,]\d*)?$/.exec(text.replace(/[\s\u00a0\u202f]/g, ""));
  return match ? match[1].replace(/\B(?=(\d{3})+$)/g, " ") + (match[2] ?? "") : text;
}

/** One amount in dollars. Closings made before the count in dollars only may hold francs too. */
export function inDollars(usd: number, fc: number, rate: number | null | undefined): number {
  return Math.round((usd + (fc && rate ? fc / rate : 0)) * 100) / 100;
}

/** Status shown to people: cash carried or taken says so, whatever the review state. */
export function displayStatus(closing: { status: ClosingStatus; carryForwardStatus?: CarryForwardStatus; reviewRequired?: boolean }) {
  if (closing.carryForwardStatus === "carried_forward") return "carried";
  if (closing.carryForwardStatus === "withdrawn") return "withdrawn";
  return closing.status;
}

/** Both currencies wrong in opposite directions while the total looks right. */
export function hidesCurrencyGap(closing: { outcome: Outcome | null; nativeDiscrepancyUSD: number | null; nativeDiscrepancyFC: number | null }) {
  return closing.outcome === "balanced" && (Math.abs(closing.nativeDiscrepancyUSD ?? 0) >= 0.01 || Math.abs(closing.nativeDiscrepancyFC ?? 0) >= 1);
}

/** Midday in Lubumbashi: the same calendar day in every time zone the app runs in. */
export const businessDay = (date: string) => new Date(`${date}T12:00:00+02:00`);
