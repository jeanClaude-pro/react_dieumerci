import { request } from "../lib/request";
import type { Pagination } from "../types/inventory";

export type TransferStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface Shop { _id: string; name: string; isActive: boolean }

/** A product that can be asked for: stock minus what pending requests already hold. */
export interface TransferProduct {
  _id: string;
  name: string;
  category?: string;
  unit: string;
  stock: number;
  pending: number;
  available: number;
  /** Sold by the piece: no decimals. */
  whole: boolean;
}

export interface TransferItem {
  product: string;
  name: string;
  unit: string;
  quantity: number;
  /** Stock as it is now (pending requests only). */
  currentStock?: number;
  stockBefore: number | null;
  stockAfter: number | null;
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
}

export interface TransferList { data: Transfer[]; pendingCount: number; pagination: Pagination }

const base = "/stock-transfers";
export const transferApi = {
  list: (params: Record<string, string>) => request<TransferList>("GET", `${base}?${new URLSearchParams(params)}`).then((r) => r.data),
  products: () => request<{ data: TransferProduct[] }>("GET", `${base}/products`).then((r) => r.data.data),
  shops: () => request<{ data: Shop[] }>("GET", `${base}/shops`).then((r) => r.data.data),
  ask: (body: { shopId: string; items: { productId: string; quantity: number }[]; note: string }, key: string) =>
    request<{ data: Transfer }>("POST", base, body, { "X-Idempotency-Key": key }).then((r) => r.data.data),
  decide: (id: string, decision: "approved" | "rejected", note: string) =>
    request<{ data: Transfer }>("POST", `${base}/${id}/decision`, { decision, note }).then((r) => r.data.data),
  cancel: (id: string) => request<{ data: Transfer }>("POST", `${base}/${id}/cancel`, {}).then((r) => r.data.data),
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
