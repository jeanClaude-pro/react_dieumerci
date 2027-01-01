import type { OpeningState } from "./opening";
import { request } from "../lib/request";
import type { Pagination } from "../types/inventory";
import type { CarryForwardStatus, ClosingStatus, Outcome } from "./logic";

/** What the server lets a cashier supervisor see (never the expected cash). */
export interface OwnClosing {
  id: string;
  businessDate: string;
  status: ClosingStatus;
  declaredByName: string;
  physicalCashUSD: number;
  physicalCashFC: number;
  normalizedPhysicalCashUSD: number | null;
  normalizedPhysicalCashFC: number | null;
  exchangeRate: number | null;
  observations: string;
  submittedAt: string | null;
  validatedAt: string | null;
  rejectionReason: string;
  correctionPending: boolean;
}

export interface TodayState {
  businessDate: string;
  rate: { rate: number; effectiveFrom: string | null } | null;
  closing: OwnClosing | null;
  canCorrect: boolean;
  canResubmit: boolean;
  draft: OwnClosing | null;
  rejected: OwnClosing[];
  /** Expense receipts printed and not scanned yet. */
  receiptsToScan?: number;
}

export interface ClosingRow {
  _id: string;
  businessDate: string;
  status: ClosingStatus;
  declaredByName: string;
  physicalCashUSD: number;
  physicalCashFC: number;
  normalizedPhysicalCashUSD: number;
  normalizedPhysicalCashFC: number;
  /** "Trésorerie nette" of the reports for that day, frozen at the count. */
  theoreticalNetCashUSD: number;
  expectedPhysicalCashUSD: number;
  expectedPhysicalCashFC: number;
  /** The closing: counted cash − net cash. */
  discrepancyUSD: number;
  discrepancyFC: number;
  nativeDiscrepancyUSD: number;
  nativeDiscrepancyFC: number;
  currencySplitReliable: boolean;
  outcome: Outcome;
  reviewRequired: boolean;
  revision: number;
  submittedAt: string;
  validatedAt: string | null;
  carryForwardStatus: CarryForwardStatus;
  carryForwardBusinessDate: string | null;
  exchangeRateSnapshot: { rate: number; effectiveFrom?: string | null };
}

export interface CashLine { count: number; usd: number; nativeUSD: number; nativeFC: number }

export interface FullClosing extends ClosingRow {
  observations: string;
  theoreticalNetCashFC: number;
  expectedNativeUSD: number;
  expectedNativeFC: number;
  rateValuationUSD: number;
  validatedByName: string;
  rejectedByName: string;
  rejectionReason: string;
  carriedForwardUSD: number | null;
  carriedForwardFC: number | null;
  carriedForwardByName: string;
  carriedForwardAt: string | null;
  withdrawnByName?: string;
  withdrawnAt?: string | null;
  withdrawalNote?: string;
  breakdown: {
    /** `opening`: absent on closings made before the starting cash was counted in. */
    netCash: { opening?: number; sales: number; entries: number; expenses: number; netUSD: number };
    openingKnown: boolean;
    opening: CashLine;
    cashSales: CashLine;
    cashEntries: CashLine;
    cashExpenses: CashLine;
    awaitingPayment: CashLine;
    awaitingExpenses: CashLine;
    nonCashSales: CashLine;
    nonCashEntries: CashLine;
    nonCashExpenses: CashLine;
    /** Expenses of the day whose money was still in the drawer. Absent on earlier closings. */
    toHandOver?: CashLine;
    /** Expenses of an earlier day whose money was given this day. */
    earlierHandedOver?: CashLine;
  };
}

export interface ClosingEvent {
  _id: string;
  type: string;
  at: string;
  revision: number;
  actorName: string;
  approvedByName: string;
  reason: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export interface OpeningEntry {
  _id: string;
  entryId: string;
  status: "active" | "reversed" | "deleted";
  enteredAmount: number;
  enteredCurrency: "USD" | "FC";
}

/** The day under "Rapports", from the same calculation as GET /analytics/summary. */
export interface DayReport {
  totalSales: number;
  totalRevenue: number;
  totalCustomers: number;
  unitsSold: number;
  averageTicket: number;
  openingCash: number;
  opening?: OpeningState;
  totalEntries: number;
  entryCount: number;
  totalValidatedExpenses: number;
  validatedExpenseCount: number;
  netCash: number;
  paymentMethods: { _id: string; count: number; amount: number }[];
}

export interface ClosingDetail {
  today: string;
  /** As recorded at the count, or at its last revision. */
  closing: FullClosing;
  /** The same closing with the amounts of the reports now: the one to show. */
  reported: FullClosing;
  report: DayReport;
  live: { theoreticalNetCashUSD: number; expectedNativeUSD: number; expectedNativeFC: number };
  correctionPending: boolean;
  /** Next day, and the last day that can be chosen. */
  carryForward: { destinationDate: string; lastDate: string; entries: OpeningEntry[] };
  events: ClosingEvent[];
}

export interface Declaration { physicalCashUSD: number; observations: string }

export interface CountedDay {
  id: string;
  businessDate: string;
  status: ClosingStatus;
  declaredByName: string;
  submittedAt: string | null;
  reviewRequired: boolean;
  outcome: Outcome;
  netCashUSD: number;
  openingKnown: boolean;
  /** Where the closing comes from, to the cent: opening, other methods, timing, rate, unexplained. */
  openingUSD: number;
  otherMethodsUSD: number;
  timingUSD: number;
  rateUSD: number;
  expectedUSD: number;
  countedUSD: number;
  counted: { usd: number; fc: number };
  /** The closing: counted cash − net cash. */
  gapUSD: number;
  /** What no recorded operation explains: counted − expected in the drawer. */
  unexplainedUSD: number;
  awaitingPayment: { count: number; usd: number };
  toHandOver: { count: number; usd: number };
  earlierHandedOver: { count: number; usd: number };
}

/** Counted cash beside the net cash of a period. Administrators only. */
export interface CountedCash {
  from: string;
  to: string;
  totals: { days: number; balancedDays: number; rejectedDays: number; reviewDays: number; netCashUSD: number; shortageUSD: number; surplusUSD: number; gapUSD: number; unexplainedUSD: number };
  truncated: boolean;
  days: CountedDay[];
}

const base = "/cash-closings";
export const closingApi = {
  today: () => request<TodayState>("GET", `${base}/today`).then((r) => r.data),
  submit: (body: Declaration, key: string) => request<{ closing: OwnClosing }>("POST", base, body, { "X-Idempotency-Key": key }),
  resubmit: (id: string, body: Declaration) => request<{ closing: OwnClosing }>("POST", `${base}/${id}/resubmit`, body),
  correct: (id: string, body: Declaration & { reason: string }) => request<{ pendingApproval?: boolean }>("POST", `${base}/${id}/correction`, body),
  list: (params: URLSearchParams) => request<{ today: string; data: ClosingRow[]; pagination: Pagination }>("GET", `${base}?${params}`).then((r) => r.data),
  /** `access`: proof that the password was confirmed (see Analytics.tsx). */
  counted: (from: string, to: string, access: string) => request<{ data: CountedCash }>("GET", `${base}/counted?${new URLSearchParams({ from, to })}`, undefined, access ? { "X-Reports-Access": access } : {}).then((r) => r.data.data),
  supervisors: () => request<{ data: { _id: string; name: string }[] }>("GET", `${base}/supervisors`).then((r) => r.data.data),
  detail: (id: string) => request<ClosingDetail>("GET", `${base}/${id}`).then((r) => r.data),
  act: (id: string, action: "validate" | "reject" | "reconcile" | "carry-forward" | "withdraw" | "adjust-opening" | "correction", body: object = {}) =>
    request<{ closing: FullClosing; alreadyDone?: boolean }>("POST", `${base}/${id}/${action}`, body).then((r) => r.data),
};
