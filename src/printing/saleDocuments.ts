import type { TFunction } from "i18next";
import { activeLocale } from "../i18n/translate";
import { festiveGreetingHtml } from "../utils/festiveGreeting";
import {
  getItemFcTotal,
  getItemFcUnitPrice,
  getItemUsdTotal,
  getItemUsdUnitPrice,
  getSaleFcTotal,
  type StoredSaleItemPrice,
} from "../utils/salePricing";
import { escapeHtml } from "./html";
import { line, pair, shopHeader, thermalPage, type ShopIdentity } from "./receiptParts";
import type { PrintDocument, PrintSection } from "./printDocument";
import type { PrintPreferences, SaleDocumentSelection } from "./printPreferences";
import { qrPrintSizeMm, type QrImage } from "./receiptQr";

export interface SaleReceiptData extends ShopIdentity {
  receiptFooter: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  items: Array<StoredSaleItemPrice & { name: string }>;
  subtotal: number;
  total: number;
  exchangeRate?: number;
  paymentMethod: string;
  salesPerson: string;
  date: string;
  receiptNumber: string;
}

export type SaleDocumentKind = "receipt" | "stub";

export const saleDocumentKinds = (selection: SaleDocumentSelection): SaleDocumentKind[] =>
  selection === "both" ? ["receipt", "stub"] : [selection];

const fcText = (value: number | undefined) =>
  value === undefined ? "" : ` / ${new Intl.NumberFormat(activeLocale(), { maximumFractionDigits: 0 }).format(value)}FC`;

function itemRows(data: SaleReceiptData): string {
  return data.items
    .map((item) => {
      const unit = `${getItemUsdUnitPrice(item).toFixed(2)}$${fcText(getItemFcUnitPrice(item, data.exchangeRate))}`;
      const total = `${getItemUsdTotal(item).toFixed(2)}$${fcText(getItemFcTotal(item, data.exchangeRate))}`;
      return `<div class="item-row">
          <div class="item-name">${escapeHtml(item.name)}</div>
          <div class="item-quantity">${escapeHtml(item.quantity)}</div>
          <div class="item-amount">${escapeHtml(`${item.quantity} x ${unit} = ${total}`)}</div>
        </div>`;
    })
    .join("");
}

const saleAmount = (data: SaleReceiptData, usd: number) =>
  `${usd.toFixed(2)}$${fcText(getSaleFcTotal(usd, data.items, data.exchangeRate))}`;

function qrBlock(t: TFunction, qr: QrImage, preferences: PrintPreferences): string {
  const size = `${qrPrintSizeMm(qr.modules, preferences.qrSize).toFixed(3)}mm`;
  return `<div class="receipt-qr">
        <img src="${escapeHtml(qr.dataUrl)}" style="width:${size};height:${size}" alt="${escapeHtml(t("newSale.receipt.qrAlt"))}">
        <div class="qr-promo">
          <div>${escapeHtml(t("newSale.receipt.promoTitle"))}</div>
          <div>${escapeHtml(t("newSale.receipt.promoBody"))}</div>
          <div>WhatsApp : +243 844 311 550</div>
        </div>
      </div>`;
}

function commonTop(t: TFunction, data: SaleReceiptData, notice: string | undefined, stub: boolean): string {
  return `${notice ? `<div class="notice">${escapeHtml(notice)}</div>` : ""}
      ${shopHeader(stub ? { ...data, shopRegistration: undefined } : data, t("receipt.tel"))}
      <div class="receipt-info shop-details">
        ${line(t("receipt.date"), data.date)}
        ${line(t("newSale.receipt.receiptNo"), data.receiptNumber)}
      </div>
      ${stub ? `<div class="title-bar">${escapeHtml(t("newSale.receipt.stubNo"))}${escapeHtml(data.receiptNumber)}</div>` : ""}
      <div class="box">
        ${line(t("newSale.receipt.customer"), data.customerName.toUpperCase())}
        ${data.customerPhone ? line(t("newSale.receipt.phone"), data.customerPhone) : ""}
        ${!stub && data.customerEmail ? line(t("receipt.email"), data.customerEmail) : ""}
      </div>
      <div class="title-bar">${escapeHtml(t(stub ? "newSale.receipt.itemsSold" : "newSale.receipt.itemsBought"))}</div>
      <div class="items-col-header"><span>${escapeHtml(t("newSale.receipt.item"))}</span><span>${escapeHtml(t("newSale.receipt.qty"))}</span></div>
      <div class="items-section">${itemRows(data)}</div>`;
}

const agentBox = (t: TFunction, data: SaleReceiptData) =>
  `<div class="box is-centered">${line(t("newSale.receipt.agent"), data.salesPerson.toUpperCase())}</div>`;

/**
 * Customer receipt and/or sale stub, in that order. Both sections receive the
 * same QR image, so they always carry the same token.
 */
export function buildSaleDocument(
  t: TFunction,
  data: SaleReceiptData,
  qr: QrImage,
  selection: SaleDocumentSelection,
  preferences: PrintPreferences,
  notice?: string,
): PrintDocument {
  const payment = pair("total-row", t("receipt.payment"), data.paymentMethod.toUpperCase());
  const build: Record<SaleDocumentKind, () => string> = {
    receipt: () => `${commonTop(t, data, notice, false)}
      <div class="total-section">
        ${pair("total-row", t("newSale.receipt.subtotal"), saleAmount(data, data.subtotal))}
        ${pair("total-row", t("newSale.receipt.total"), saleAmount(data, data.total))}
        ${payment}
      </div>
      ${agentBox(t, data)}
      ${qrBlock(t, qr, preferences)}
      ${festiveGreetingHtml()}
      <div class="footer">
        <div>${escapeHtml(data.receiptFooter || t("newSale.receipt.thanks"))}</div>
        <div class="small">${escapeHtml(t("newSale.receipt.noExchange"))}</div>
        <div class="small">${escapeHtml(t("newSale.receipt.noRefund"))}</div>
      </div>`,
    stub: () => `${commonTop(t, data, notice, true)}
      <div class="total-section">
        ${pair("total-row", t("newSale.receipt.saleTotal"), saleAmount(data, data.total))}
        ${payment}
      </div>
      ${agentBox(t, data)}
      ${qrBlock(t, qr, preferences)}
      <div class="footer is-boxed">
        <div>${escapeHtml(t("newSale.receipt.cashStub"))}</div>
        <div class="small">${escapeHtml(data.shopName)}</div>
        <div class="small">${escapeHtml(t("receipt.keepStub"))}</div>
        <div class="small">${escapeHtml(t("newSale.receipt.receiptNo"))}: ${escapeHtml(data.receiptNumber)}</div>
        <div class="small">${escapeHtml(t("receipt.date"))}: ${escapeHtml(data.date)}</div>
      </div>`,
  };
  const sections: PrintSection[] = saleDocumentKinds(selection).map((kind) => ({
    id: kind,
    html: thermalPage(build[kind](), { watermark: true }),
    requiresQr: true,
  }));
  return {
    title: t(selection === "stub" ? "newSale.receipt.stubTitle" : "newSale.receipt.title"),
    format: "thermal",
    sections,
  };
}
