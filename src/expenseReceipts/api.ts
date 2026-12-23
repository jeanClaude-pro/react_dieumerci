import { request } from "../lib/request";

/** Receipt and money of a validated expense. Absent on expenses validated before this control. */
export interface Payout {
  status: "to_print" | "printed" | "paid";
  issue: number;
  printedAt?: string | null;
  printedByName?: string;
  paidAt?: string | null;
  paidByName?: string;
  reopenedAt?: string | null;
  reopenedByName?: string;
  reopenReason?: string;
}

export interface ScannedExpense {
  _id: string;
  expenseId: string;
  reason: string;
  recipientName: string;
  recipientPhone: string;
  amount: number;
  enteredAmount?: number;
  enteredCurrency?: "USD" | "FC";
}

export interface ScanAnswer { expense: ScannedExpense | null; paidAt?: string | null; paidByName?: string }

export const expenseReceiptApi = {
  /** Allowed once. The same key finishes a print whose answer was lost. */
  print: <T,>(id: string, key: string) =>
    request<{ expense: T; receiptToken: string }>("POST", `/expenses/${id}/receipt`, {}, { "X-Idempotency-Key": key }).then((answer) => answer.data),
  /** The same key until an answer comes: a retry is never a second use. */
  scan: (token: string, key: string) => request<ScanAnswer>("POST", "/expenses/payout/scan", { token }, { "X-Idempotency-Key": key }).then((answer) => answer.data),
  reopen: <T,>(id: string, reason: string) => request<{ expense: T }>("POST", `/expenses/${id}/receipt/reopen`, { reason }).then((answer) => answer.data),
};
