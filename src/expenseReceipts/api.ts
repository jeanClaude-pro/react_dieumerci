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

/** Has the money of an entry been received at the cash desk? */
export interface Reception {
  status: "pending" | "received";
  receivedAt?: string | null;
  receivedByName?: string;
}

interface ScannedEntry {
  _id: string;
  entryId: string;
  source: string;
  category: string;
  description?: string;
  receivedFrom: { name: string; phone: string };
  amount: number;
  enteredAmount?: number;
  enteredCurrency?: "USD" | "FC";
}

interface EntryScanAnswer { entry: ScannedEntry | null; receivedAt?: string | null; receivedByName?: string }

/** Code of an entry's papers; null for an entry recorded before they had one. */
export const entryReceiptCode = (id: string) =>
  request<{ receiptToken: string | null }>("POST", `/entries/${id}/receipt`, {}).then((answer) => answer.data.receiptToken);

/** What the scanner shows is the same for both: who, how much, why. */
export const entryAsScanned = ({ entry, receivedAt, receivedByName }: EntryScanAnswer, label: (entry: ScannedEntry) => string): ScanAnswer => ({
  expense: entry && { _id: entry._id, expenseId: entry.entryId, reason: label(entry), recipientName: entry.receivedFrom.name, recipientPhone: entry.receivedFrom.phone, amount: entry.amount, enteredAmount: entry.enteredAmount, enteredCurrency: entry.enteredCurrency },
  paidAt: receivedAt, paidByName: receivedByName,
});

export const scanEntry = (token: string, key: string) =>
  request<EntryScanAnswer>("POST", "/entries/reception/scan", { token }, { "X-Idempotency-Key": key }).then((answer) => answer.data);

export interface ScanAnswer { expense: ScannedExpense | null; paidAt?: string | null; paidByName?: string }

export const expenseReceiptApi = {
  /** Allowed once. The same key finishes a print whose answer was lost. */
  print: <T,>(id: string, key: string) =>
    request<{ expense: T; receiptToken: string }>("POST", `/expenses/${id}/receipt`, {}, { "X-Idempotency-Key": key }).then((answer) => answer.data),
  /** The same key until an answer comes: a retry is never a second use. */
  scan: (token: string, key: string) => request<ScanAnswer>("POST", "/expenses/payout/scan", { token }, { "X-Idempotency-Key": key }).then((answer) => answer.data),
  reopen: <T,>(id: string, reason: string) => request<{ expense: T }>("POST", `/expenses/${id}/receipt/reopen`, { reason }).then((answer) => answer.data),
};
