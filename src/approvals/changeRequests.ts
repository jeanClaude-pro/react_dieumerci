import type { TFunction } from "i18next";
import { formatNumber, formatUSD } from "../i18n/format";

/**
 * Modifications asked for by non-administrators (server: /api/approvals).
 * Nothing changes in the business data until an administrator approves the
 * request; the server then applies it exactly as it was submitted.
 */
export type ChangeRequestStatus = "pending" | "applying" | "approved" | "rejected";

export interface ChangeRequest {
  _id: string;
  action: string;
  resourceType: "expense" | "exchangeRate" | "sale" | "user" | string;
  resourceId?: string | null;
  reference?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string;
  status: ChangeRequestStatus;
  requestedByName?: string;
  requestedByRole?: string;
  requestedAt: string;
  reviewedByName?: string;
  reviewedAt?: string | null;
  reviewNote?: string;
  applyError?: string;
}

/** Event fired after a request is sent or decided, so open lists refresh. */
export const APPROVALS_CHANGED_EVENT = "approvalRequestsChanged";

export function announceApprovalChange() {
  window.dispatchEvent(new Event(APPROVALS_CHANGED_EVENT));
}

/** 202 Accepted: the server stored the request instead of applying it. */
export function isPendingApproval(response: Pick<Response, "status">) {
  return response.status === 202;
}

const FIELD_ORDER = [
  "type", "reason", "recipientName", "recipientPhone", "amount", "paymentMethod", "status",
  "rate", "notes", "isActive", "username", "email", "physicalCashUSD", "physicalCashFC", "observations",
] as const;

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
  changed: boolean;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Rows to show for a request: every known field present on either side. */
export function fieldChanges(request: Pick<ChangeRequest, "before" | "after">): FieldChange[] {
  const before = request.before || {};
  const after = request.after || {};
  return FIELD_ORDER
    .filter((field) => field in before || field in after)
    .map((field) => {
      const from = before[field];
      const to = request.after ? after[field] : undefined;
      const changed = request.after ? !same(from, to) || (field === "amount" && !same(before.currency, after.currency)) : true;
      return { field, before: from, after: to, changed };
    });
}

/** Human value of one field, in the interface language. */
export function formatFieldValue(t: TFunction, field: string, value: unknown, side?: Record<string, unknown> | null): string {
  if (value === undefined || value === null || value === "") return "—";
  switch (field) {
    case "amount": {
      const currency = String(side?.currency || "USD");
      const amount = Number(value);
      if (!Number.isFinite(amount)) return String(value);
      return currency === "FC" || currency === "CDF" ? `${formatNumber(amount, 0)} FC` : formatUSD(amount);
    }
    case "rate": {
      const rate = Number(value);
      return Number.isFinite(rate) ? t("approvals.rateValue", { rate: formatNumber(rate, 0) }) : String(value);
    }
    case "physicalCashUSD":
      return formatUSD(Number(value));
    case "physicalCashFC":
      return `${formatNumber(Number(value), 0)} FC`;
    case "paymentMethod":
      return t(`payment.${String(value)}`, { defaultValue: String(value) });
    case "status":
      return t(`expenses.status.${String(value)}`, { defaultValue: String(value) });
    case "isActive":
      return value ? t("common.active") : t("common.inactive");
    case "type":
      return t(`approvals.types.${String(value)}`, { defaultValue: String(value) });
    default:
      return String(value);
  }
}

export function actionLabel(t: TFunction, action: string) {
  return t(`approvals.actions.${action.replace(".", "_")}`, { defaultValue: action });
}
