import type { TFunction } from "i18next";
import { BadgeCheck, Landmark, Package, ShieldCheck, ShoppingCart, Wallet } from "lucide-react";
import type { ComponentType } from "react";
import type { NotificationCategory } from "./logic";
import type { NotificationItem } from "./types";
import { roleLabel } from "../i18n/nav";
import { formatBusinessDay, formatNumber, formatUSD } from "../i18n/format";
import { actionLabel } from "../approvals/changeRequests";

export const CATEGORY_ICONS: Record<NotificationCategory, ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>> = {
  sales: ShoppingCart,
  finance: Wallet,
  debts: Landmark,
  inventory: Package,
  verification: BadgeCheck,
  administration: ShieldCheck,
};

// Every placeholder used by the event texts gets a value, so a missing
// parameter shows "—" instead of a raw {{placeholder}}.
const PARAM_NAMES = [
  "saleNumber", "requestedBy", "reviewedBy", "actor", "expenseId", "kind", "entryId", "creditorName",
  "productName", "stage", "reason", "count", "username", "role", "fromRole", "toRole", "previousRate", "newRate",
  "action", "reference", "businessDate", "destinationDate", "outcome", "shopName",
];

export function notificationTexts(t: TFunction, item: Pick<NotificationItem, "type" | "params">) {
  const params = item.params || {};
  const values: Record<string, string> = {};
  const dash = t("notifications.params.unknown");
  for (const name of PARAM_NAMES) {
    const raw = params[name];
    values[name] = raw === undefined || raw === null || raw === "" ? dash : String(raw);
  }
  for (const name of ["role", "fromRole", "toRole"]) if (params[name]) values[name] = roleLabel(t, String(params[name]));
  for (const name of ["kind", "stage", "reason"]) {
    if (params[name]) values[name] = t(`notifications.params.${String(params[name])}`, { defaultValue: String(params[name]) });
  }
  if (params.action) values.action = actionLabel(t, String(params.action));
  for (const name of ["previousRate", "newRate", "count"]) {
    if (typeof params[name] === "number") values[name] = formatNumber(params[name] as number);
  }
  for (const name of ["businessDate", "destinationDate"]) if (params[name]) values[name] = formatBusinessDay(String(params[name]));
  if (params.outcome) {
    values.outcome = params.outcome === "balanced"
      ? t("cashClosing.outcome.balanced")
      : t(`notifications.params.cash_${String(params.outcome)}`, { amount: formatUSD(Number(params.amountUSD)) });
  }
  return {
    title: t(`notifications.events.${item.type}.title`, { defaultValue: t("notifications.title") }),
    body: t(`notifications.events.${item.type}.body`, { ...values, defaultValue: "" }),
  };
}
