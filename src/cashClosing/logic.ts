/**
 * Typing helpers and the live preview of a cash declaration. The server
 * recomputes every amount from the two counted values alone.
 */
export const MAX_USD = 5_000_000;
export const MAX_FC = 20_000_000_000;

export type Currency = "USD" | "FC";
export type Outcome = "balanced" | "shortage" | "surplus";
export type ClosingStatus = "draft" | "submitted" | "validated" | "rejected";
export type CarryForwardStatus = "none" | "eligible" | "carried_forward" | "withdrawn";

/** "4 200 000" and "2500,50" as people write them; null when not a valid amount. */
export function parseCash(text: string, currency: Currency): number | null {
  const value = text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (!(currency === "FC" ? /^\d{1,12}$/ : /^\d{1,9}(\.\d{1,2})?$/).test(value)) return null;
  const amount = Number(value);
  return amount <= (currency === "FC" ? MAX_FC : MAX_USD) ? amount : null;
}

export interface CashPreview {
  fcInUSD: number;
  totalUSD: number;
  totalFC: number;
}

export function previewCash(usd: number, fc: number, rate: number | null | undefined): CashPreview | null {
  if (!rate || rate <= 0) return null;
  const cents = (value: number) => Math.round(value * 100) / 100;
  return { fcInUSD: cents(fc / rate), totalUSD: cents(usd + fc / rate), totalFC: Math.round(usd * rate + fc) };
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
