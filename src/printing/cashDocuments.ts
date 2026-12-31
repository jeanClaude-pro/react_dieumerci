import type { TFunction } from "i18next";
import { festiveGreetingHtml } from "../utils/festiveGreeting";
import { escapeHtml } from "./html";
import { line, pair, shopHeader, thermalPage, type ShopIdentity } from "./receiptParts";
import type { PrintDocument, PrintSection } from "./printDocument";
import { qrImageHtml, type QrImage } from "./receiptQr";

export interface EntryPrintData {
  shop: ShopIdentity;
  date: string;
  receiptNumber: string;
  receivedFrom: { name: string; phone: string; email?: string };
  description?: string;
  /** Already translated labels. */
  source: string;
  category: string;
  paymentMethod: string;
  amount: string;
  /** Shown on the receipt only, when the amount was entered in FC. */
  usdEquivalent?: string;
  agent: string;
  /** First entry in normal type, the others smaller. */
  footer: string[];
}

export interface ExpensePrintData {
  shop: ShopIdentity;
  date: string;
  receiptNumber: string;
  reason: string;
  recipientName: string;
  recipientPhone: string;
  paymentMethod: string;
  amount: string;
  validatedBy: string;
  validatedAt: string;
}

const info = (t: TFunction, data: { date: string; receiptNumber: string }) => `<div class="receipt-info shop-details">
        ${line(t("receipt.date"), data.date)}
        ${line(t("receipt.receiptNo"), data.receiptNumber)}
      </div>`;

const footerLines = (lines: string[]) =>
  lines.map((text, index) => `<div${index ? ' class="small"' : ""}>${escapeHtml(text)}</div>`).join("");

function entryBody(t: TFunction, data: EntryPrintData, stub: boolean): string {
  const { receivedFrom } = data;
  return `<div class="box is-centered">
        ${line(t("receipt.receivedFrom"), receivedFrom.name.toUpperCase())}
        ${line(t("receipt.phone"), receivedFrom.phone)}
        ${!stub && receivedFrom.email ? line(t("receipt.email"), receivedFrom.email) : ""}
      </div>
      ${data.description ? `<div class="box">${line(t("receipt.description"), data.description)}</div>` : ""}
      <div class="title-bar">${escapeHtml(t("receipt.entryDetails"))}</div>
      ${pair("detail-row", t("receipt.source"), data.source)}
      ${pair("detail-row", t("receipt.category"), data.category)}
      ${pair("detail-row", t("receipt.paymentMethod"), data.paymentMethod.toUpperCase())}
      <div class="total-section">
        ${pair("total-row", t("receipt.amountReceived"), data.amount)}
        ${!stub && data.usdEquivalent ? pair("total-row", t("receipt.usdEquivalent"), data.usdEquivalent) : ""}
      </div>
      <div class="box is-centered">${line(t("receipt.recordedBy"), data.agent.toUpperCase())}</div>`;
}

/** Finds the entry again (administrators, "Scanner un reçu"). */
const entryQrBlock = (t: TFunction, qr: QrImage) => `<div class="receipt-qr">${qrImageHtml(qr, t("receiptPdf.qrAlt"))}</div>`;

/** Cash-in receipt and/or stub. `history` uses the compact layout of the reprint. */
export function buildEntryDocument(
  t: TFunction,
  data: EntryPrintData,
  kinds: Array<"receipt" | "stub">,
  layout: "cashier" | "history" = "cashier",
  qr?: QrImage,
): PrintDocument {
  const look = layout === "history" ? { watermark: true } : { large: true };
  const build = {
    receipt: () => `${shopHeader(data.shop, t("receipt.tel"))}
      ${info(t, data)}
      <div class="title-bar is-strong">${escapeHtml(t("receipt.entryConfirmed"))}</div>
      ${entryBody(t, data, false)}
      ${qr ? entryQrBlock(t, qr) : ""}
      ${festiveGreetingHtml(data.shop.festive)}
      <div class="footer">${footerLines(data.footer)}</div>`,
    stub: () => `${shopHeader({ ...data.shop, shopRegistration: undefined }, t("receipt.tel"))}
      ${info(t, data)}
      <div class="title-bar">${escapeHtml(t("receipt.entryStubNo"))}${escapeHtml(data.receiptNumber)}</div>
      ${entryBody(t, data, true)}
      ${qr ? entryQrBlock(t, qr) : ""}
      <div class="footer is-boxed">${footerLines([
        t("receipt.entryStub"),
        data.shop.shopName,
        t("receipt.keepStub"),
        `${t("receipt.receiptNo")}: ${data.receiptNumber}`,
        `${t("receipt.date")}: ${data.date}`,
        `${t("receipt.source")}: ${data.source}`,
        `${t("receipt.amount")}: ${data.amount}`,
      ])}</div>`,
  };
  const sections: PrintSection[] = kinds.map((kind) => ({ id: kind, html: thermalPage(build[kind](), look) }));
  return {
    title: t(kinds[0] === "stub" ? "receipt.entryStubTitle" : "receipt.entryReceiptTitle"),
    format: "thermal",
    sections,
  };
}

function expenseQrBlock(t: TFunction, qr: QrImage): string {
  return `<div class="receipt-qr">
        ${qrImageHtml(qr, t("expenseReceipt.print.qrAlt"))}
        <div class="qr-promo">
          <div>${escapeHtml(t("expenseReceipt.print.scan"))}</div>
          <div>${escapeHtml(t("expenseReceipt.print.once"))}</div>
        </div>
      </div>`;
}

/** `qr`: single-use control code. Expenses validated before it existed print without. */
export function buildExpenseDocument(t: TFunction, data: ExpensePrintData, qr?: QrImage): PrintDocument {
  const html = `${shopHeader(data.shop, t("receipt.tel"))}
      ${info(t, data)}
      <div class="title-bar">${escapeHtml(t("receipt.expenseReceipt"))}</div>
      ${pair("detail-row", t("receipt.reason"), data.reason.toUpperCase())}
      ${pair("detail-row", t("receipt.recipient"), data.recipientName.toUpperCase())}
      ${pair("detail-row", t("receipt.phone"), data.recipientPhone)}
      ${pair("detail-row", t("receipt.amount"), data.amount)}
      ${pair("detail-row", t("receipt.payment"), data.paymentMethod.toUpperCase())}
      <div class="total-section">${pair("total-row", t("receipt.totalAmount"), data.amount)}</div>
      <div class="box is-centered">
        ${line(t("receipt.validatedBy"), data.validatedBy)}
        ${line(t("receipt.on"), data.validatedAt)}
      </div>
      ${qr ? expenseQrBlock(t, qr) : ""}
      ${festiveGreetingHtml(data.shop.festive)}
      <div class="footer">${footerLines([
        t("receipt.expenseStub"),
        t("receipt.keepStub"),
        `${t("receipt.receiptNo")}: ${data.receiptNumber}`,
        `${t("receipt.date")}: ${data.date}`,
      ])}</div>`;
  return {
    title: t("receipt.expenseReceiptTitle"),
    format: "thermal",
    sections: [{ id: "receipt", html: thermalPage(html, { large: true }), ...(qr ? { requiresQr: true } : {}) }],
  };
}
