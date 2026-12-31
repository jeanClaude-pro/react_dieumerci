import type { FestiveMessage } from "../utils/festiveGreeting";
import { escapeHtml } from "./html";

export interface ShopIdentity {
  shopName: string;
  shopAddress: string;
  shopNumber: string;
  shopRegistration?: string;
  /** Message of the season; printed only between its two dates. */
  festive?: FestiveMessage | null;
}

/** "label: value", with the value escaped. Labels come from the translations. */
export const line = (label: string, value: unknown) => `<div>${escapeHtml(label)}: ${escapeHtml(value)}</div>`;

export const pair = (className: "detail-row" | "total-row", label: string, value: unknown) =>
  `<div class="${className}"><div>${escapeHtml(label)}:</div><div>${escapeHtml(value)}</div></div>`;

export function shopHeader(shop: ShopIdentity, telLabel: string): string {
  return `<div class="header">
        <div class="shop-name">${escapeHtml(shop.shopName)}</div>
        <div class="shop-details">${escapeHtml(shop.shopAddress)}</div>
        <div class="shop-details">${escapeHtml(telLabel)}: ${escapeHtml(shop.shopNumber)}</div>
        ${shop.shopRegistration ? `<div class="shop-details">${escapeHtml(shop.shopRegistration)}</div>` : ""}
      </div>`;
}

export const CUT_LINE = `<div class="cut-line">✄ ────────────────────────── ✄</div>`;

export function thermalPage(content: string, { large = false, watermark = false } = {}): string {
  const logo = watermark
    ? `<img class="logo-watermark" data-print-optional src="${escapeHtml(window.location.origin)}/logo.jpeg" alt="">`
    : "";
  return `<div class="thermal${large ? " is-large" : ""}">${logo}<div class="content-wrapper">${content}${CUT_LINE}</div></div>`;
}
