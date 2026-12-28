import { request } from "../lib/request";
import type { Pagination } from "../types/inventory";

export type TransferStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface Shop { _id: string; name: string; isActive: boolean }

/** A product that can be asked for. How many are left is the administrators' business. */
export interface TransferProduct {
  _id: string;
  name: string;
  category?: string;
  unit: string;
  /** Sold by the piece: no decimals. */
  whole: boolean;
}

export interface TransferItem {
  product: string;
  name: string;
  unit: string;
  quantity: number;
  /** Administrators only: stock now (pending requests), and around the approval. */
  currentStock?: number;
  stockBefore?: number | null;
  stockAfter?: number | null;
}

/** The goods of a confirmed transfer, from the slip to "Contrôle sortie". */
export interface TransferExit {
  status: "to_print" | "printed" | "out";
  prints: number;
  printedAt?: string | null;
  printedByName?: string;
  outAt?: string | null;
  outByName?: string;
}

export interface Transfer {
  _id: string;
  number: string;
  shopName: string;
  items: TransferItem[];
  note: string;
  status: TransferStatus;
  requestedByName: string;
  requestedAt: string;
  reviewedByName: string;
  reviewedAt: string | null;
  reviewNote: string;
  /** Absent before the approval, and on transfers approved before this control. */
  exit?: TransferExit;
}

export interface TransferList { data: Transfer[]; pendingCount: number; toControlCount?: number; pagination: Pagination }

const base = "/stock-transfers";
export const transferApi = {
  list: (params: Record<string, string>) => request<TransferList>("GET", `${base}?${new URLSearchParams(params)}`).then((r) => r.data),
  products: () => request<{ data: TransferProduct[] }>("GET", `${base}/products`).then((r) => r.data.data),
  shops: () => request<{ data: Shop[] }>("GET", `${base}/shops`).then((r) => r.data.data),
  ask: (body: { shopId: string; items: { productId: string; quantity: number }[]; note: string }, key: string) =>
    request<{ data: Transfer }>("POST", base, body, { "X-Idempotency-Key": key }).then((r) => r.data.data),
  decide: (id: string, decision: "approved" | "rejected", note: string) =>
    request<{ data: Transfer }>("POST", `${base}/${id}/decision`, { decision, note }).then((r) => r.data.data),
  /** The code to print on the slip. Every copy carries the same one, which works once. */
  slip: (id: string) => request<{ data: Transfer; code: string }>("POST", `${base}/${id}/receipt`, {}).then((r) => r.data),
  addShop: (name: string) => request<{ data: Shop }>("POST", `${base}/shops`, { name }).then((r) => r.data.data),
  updateShop: (id: string, change: { name?: string; isActive?: boolean }) => request<{ data: Shop }>("PUT", `${base}/shops/${id}`, change).then((r) => r.data.data),
};

/** "2,5" as people write it; null when it is not a quantity of this product. */
export function parseQuantity(text: string, whole: boolean): number | null {
  const value = text.trim().replace(",", ".");
  if (!(whole ? /^\d{1,7}$/ : /^\d{1,7}(\.\d{1,3})?$/).test(value)) return null;
  const quantity = Number(value);
  return quantity > 0 ? quantity : null;
}
