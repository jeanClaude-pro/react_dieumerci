import type { TFunction } from "i18next";
import type { jsPDF } from "jspdf";
import { formatDateTime } from "../i18n/format";
import type { Transfer } from "../stockTransfers/api";
import { formatQuantity } from "../utils/inventoryFormat";
import { pdfSafe } from "../utils/pdfText";
import type { EntryPrintData, ExpensePrintData } from "./cashDocuments";
import type { ShopIdentity } from "./receiptParts";
import type { QrImage } from "./receiptQr";
import { saleAmount, saleItemTexts, type SaleReceiptData } from "./saleDocuments";

/**
 * Receipts as PDF files, to send (WhatsApp, e-mail…). One A5 design for every
 * kind of receipt; the thermal documents are unchanged. The QR of an entry, an
 * expense or a transfer only finds the record again: it never hands money over
 * nor lets goods out, which stays the role of the printed paper.
 */
export interface ReceiptPdf {
  kind: "sale" | "entry" | "expense" | "transfer" | "closing";
  shop: ShopIdentity;
  title: string;
  number: string;
  date: string;
  hero: { label: string; value: string; note?: string };
  rows: [label: string, value: string][];
  items?: { title: string; lines: { name: string; detail: string; total?: string }[] };
  totals?: [label: string, value: string][];
  /** Groups of figures, each with an optional closing line. */
  tables?: { title: string; rows: [label: string, value: string][]; total?: [label: string, value: string] }[];
  signatures?: string[];
  /** A page of figures (cash closing) prints better on A4. */
  format?: "a5" | "a4";
  qr?: QrImage;
  qrText: string;
  notes: string[];
}

type Rgb = readonly [number, number, number];
const NAVY: Rgb = [15, 23, 42];
const MUTED: Rgb = [100, 116, 139];
const LINE: Rgb = [226, 232, 240];
const WHITE: Rgb = [255, 255, 255];
const TONES: Record<ReceiptPdf["kind"], { accent: Rgb; tint: Rgb }> = {
  sale: { accent: [30, 64, 175], tint: [239, 246, 255] },
  entry: { accent: [21, 128, 61], tint: [240, 253, 244] },
  expense: { accent: [180, 83, 9], tint: [255, 251, 235] },
  transfer: { accent: [91, 33, 182], tint: [245, 243, 255] },
  closing: { accent: [15, 118, 110], tint: [240, 253, 250] },
};

/** The logo is decoration: without it the PDF is still complete. */
export async function loadLogo(): Promise<string | null> {
  try {
    const response = await fetch("/logo.jpeg");
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null;
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function drawReceipt(doc: jsPDF, data: ReceiptPdf, logo: string | null): void {
  const { accent, tint } = TONES[data.kind];
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = W > 200 ? 18 : 12;
  const CW = W - M * 2;
  const BOTTOM = H - 14;
  let y = 0;
  const font = (size: number, color: Rgb, bold = false) => { doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size); doc.setTextColor(...color); };
  const wrap = (text: string, width: number): string[] => doc.splitTextToSize(pdfSafe(text), width);
  /** Largest size, from `size` down, at which the text holds on one line. */
  const fitted = (text: string, size: number, width: number, color: Rgb, smallest = 9) => {
    let current = size;
    font(current, color, true);
    while (current > smallest && doc.getTextWidth(text) > width) font(current -= 0.5, color, true);
  };
  const rule = (at: number) => { doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(M, at, W - M, at); };

  const header = () => {
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, W, 30, "F");
    doc.setFillColor(...accent);
    doc.rect(0, 30, W, 1.6, "F");
    let x = M;
    if (logo) {
      doc.setFillColor(...WHITE);
      doc.roundedRect(M, 5, 20, 20, 2, 2, "F");
      try { doc.addImage(logo, "JPEG", M + 1, 6, 18, 18, "logo"); } catch { /* decoration only */ }
      x += 25;
    }
    const width = W - M - x;
    const name = pdfSafe(data.shop.shopName);
    fitted(name, 15, width, WHITE);
    doc.text(name, x, 11.5);
    font(7.5, [203, 213, 225]);
    const details = [data.shop.shopAddress, data.shop.shopNumber, data.shop.shopRegistration].filter(Boolean).flatMap((line) => wrap(line!, width));
    doc.text(details.slice(0, 4), x, 16.5, { lineHeightFactor: 1.35 });
    y = 41;
  };
  const ensure = (need: number) => { if (y + need > BOTTOM) { doc.addPage(); header(); } };

  header();

  // What it is, its number, its date.
  font(14, NAVY, true);
  doc.text(wrap(data.title, CW), M, y);
  y += 6;
  font(8, MUTED);
  doc.text(pdfSafe(data.number), M, y);
  doc.text(pdfSafe(data.date), W - M, y, { align: "right" });
  y += 5;

  // The one thing everybody looks for.
  const note = data.hero.note ? wrap(data.hero.note, CW - 14) : [];
  const heroHeight = 21 + note.length * 4;
  doc.setFillColor(...tint);
  doc.roundedRect(M, y, CW, heroHeight, 2.5, 2.5, "F");
  doc.setFillColor(...accent);
  doc.roundedRect(M, y, 2, heroHeight, 1, 1, "F");
  font(7.5, MUTED, true);
  doc.text(pdfSafe(data.hero.label.toUpperCase()), M + 7, y + 7);
  const value = pdfSafe(data.hero.value);
  fitted(value, 21, CW - 14, accent);
  doc.text(value, M + 7, y + 16);
  if (note.length) { font(8, MUTED); doc.text(note, M + 7, y + 21.5); }
  y += heroHeight + 7;

  for (const [label, text] of data.rows) {
    if (!text) continue;
    font(9.5, NAVY, true);
    const lines = wrap(text, CW * 0.62);
    const height = Math.max(1, lines.length) * 4.2 + 3.4;
    ensure(height);
    doc.text(lines, W - M, y, { align: "right" });
    font(8.5, MUTED);
    doc.text(wrap(label, CW * 0.36), M, y);
    rule(y + height - 5);
    y += height;
  }

  if (data.items) {
    y += 2;
    ensure(20);
    doc.setFillColor(...NAVY);
    doc.roundedRect(M, y - 4, CW, 7, 1.2, 1.2, "F");
    font(8, WHITE, true);
    doc.text(pdfSafe(data.items.title.toUpperCase()), M + 3, y + 0.7);
    y += 8;
    for (const item of data.items.lines) {
      font(9, NAVY, true);
      const total = item.total ? pdfSafe(item.total) : "";
      const totalWidth = total ? doc.getTextWidth(total) + 4 : 0;
      const name = wrap(item.name, CW - totalWidth);
      const height = name.length * 4 + 7;
      ensure(height);
      font(9, NAVY, true);
      doc.text(name, M, y);
      if (total) doc.text(total, W - M, y, { align: "right" });
      font(8, MUTED);
      doc.text(pdfSafe(item.detail), M, y + name.length * 4);
      rule(y + height - 4.5);
      y += height;
    }
  }

  // On A4 the groups of figures stand two by two, and hold on one page.
  const perLine = W > 200 ? 2 : 1;
  const tables = data.tables ?? [];
  for (let index = 0; index < tables.length; index += perLine) {
    const group = tables.slice(index, index + perLine);
    const width = (CW - 10 * (perLine - 1)) / perLine;
    const height = Math.max(...group.map((table) => (table.rows.length + (table.total ? 1 : 0)) * 6 + 10));
    y += 3;
    ensure(height);
    group.forEach((table, column) => {
      const left = M + column * (width + 10);
      const right = left + width;
      let at = y;
      font(9.5, accent, true);
      doc.text(pdfSafe(table.title), left, at);
      at += 6;
      for (const [label, text] of table.rows) {
        font(8.5, NAVY);
        doc.text(pdfSafe(label), left, at);
        doc.text(pdfSafe(text), right, at, { align: "right" });
        doc.setDrawColor(...LINE);
        doc.setLineWidth(0.2);
        doc.line(left, at + 1.9, right, at + 1.9);
        at += 6;
      }
      if (table.total) {
        doc.setFillColor(...tint);
        doc.rect(left, at - 4.1, width, 6.6, "F");
        const [label, value] = table.total.map(pdfSafe);
        font(9.5, accent, true);
        doc.text(value, right - 2, at + 0.4, { align: "right" });
        fitted(label, 9.5, width - 8 - doc.getTextWidth(value), accent, 7);
        doc.text(label, left + 2, at + 0.4);
      }
    });
    y += height;
  }

  if (data.totals?.length) {
    ensure(data.totals.length * 6 + 2);
    data.totals.forEach(([label, text], index) => {
      const last = index === data.totals!.length - 1;
      font(last ? 11 : 9, last ? accent : NAVY, last);
      doc.text(pdfSafe(label), M, y);
      doc.text(pdfSafe(text), W - M, y, { align: "right" });
      y += 6;
    });
  }

  if (data.signatures?.length) {
    ensure(24);
    y += 14;
    const width = (CW - 10 * (data.signatures.length - 1)) / data.signatures.length;
    data.signatures.forEach((label, index) => {
      const x = M + index * (width + 10);
      doc.setDrawColor(...MUTED);
      doc.setLineWidth(0.3);
      doc.line(x, y, x + width, y);
      font(7.5, MUTED);
      doc.text(pdfSafe(label), x + width / 2, y + 4, { align: "center" });
    });
    y += 9;
  }

  // QR and closing words, together at the foot of the last page.
  const qrSize = data.qr ? 28 : 0;
  const textX = data.qr ? M + qrSize + 4 : M;
  font(8, MUTED);
  const help = wrap(data.qrText, W - M - textX - 2);
  font(8.5, NAVY, true); // measured as it is drawn
  const notes = data.notes.filter(Boolean).flatMap((text) => wrap(text, W - M - textX - 2));
  const block = Math.max(qrSize, (help.length + notes.length) * 4 + 8);
  ensure(block + 4);
  y = Math.max(y + 2, BOTTOM - block);
  rule(y - 2);
  if (data.qr) doc.addImage(data.qr.dataUrl, "PNG", M - 2, y, qrSize, qrSize);
  font(8.5, NAVY, true);
  if (notes.length) doc.text(notes, textX, y + 6);
  font(8, MUTED);
  if (help.length) doc.text(help, textX, y + 6 + notes.length * 4 + (notes.length ? 1.5 : 0));

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    rule(H - 11);
    font(7, MUTED);
    doc.text(pdfSafe(`${data.shop.shopName} · ${data.number}`), M, H - 6.5);
    doc.text(`${page} / ${pages}`, W - M, H - 6.5, { align: "right" });
  }
}

export type SendOutcome = "shared" | "downloaded" | "cancelled";

/** On a phone, the share sheet (WhatsApp, e-mail…); on a computer, or when it is refused, a download. */
export async function deliverPdf(blob: Blob, fileName: string, title: string): Promise<SendOutcome> {
  const file = new File([blob], fileName, { type: "application/pdf" });
  if (window.matchMedia?.("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "downloaded";
}

export async function sendReceiptPdf(data: ReceiptPdf): Promise<SendOutcome> {
  const [{ jsPDF: Pdf }, logo] = await Promise.all([import("jspdf"), loadLogo()]);
  const doc = new Pdf({ unit: "mm", format: data.format ?? "a5" });
  doc.setProperties({ title: `${data.title} ${data.number}`, author: data.shop.shopName });
  drawReceipt(doc, data, logo);
  return deliverPdf(doc.output("blob"), `${data.kind}-${data.number.replace(/[^A-Za-z0-9_-]+/g, "-")}.pdf`, data.title);
}

// ------------------------------------------------------- the four receipts

export const entryPdf = (t: TFunction, data: EntryPrintData, qr: QrImage): ReceiptPdf => ({
  kind: "entry", shop: data.shop, title: t("receipt.entryReceiptTitle"), number: data.receiptNumber, date: data.date, qr,
  hero: { label: t("receiptPdf.amountReceived"), value: data.amount, note: data.usdEquivalent ? `= ${data.usdEquivalent}` : undefined },
  rows: [
    [t("receiptPdf.receivedFrom"), data.receivedFrom.name], [t("receiptPdf.phone"), data.receivedFrom.phone], [t("receiptPdf.email"), data.receivedFrom.email ?? ""],
    [t("receiptPdf.source"), data.source], [t("receiptPdf.category"), data.category], [t("receiptPdf.payment"), data.paymentMethod],
    [t("receiptPdf.description"), data.description ?? ""], [t("receipt.recordedBy"), data.agent],
  ],
  signatures: [t("receiptPdf.signGiver"), t("receiptPdf.signCashier")],
  notes: data.footer.slice(0, 2),
  qrText: t("receiptPdf.qrFind"),
});

export const expensePdf = (t: TFunction, data: ExpensePrintData, qr: QrImage): ReceiptPdf => ({
  kind: "expense", shop: data.shop, title: t("receipt.expenseReceiptTitle"), number: data.receiptNumber, date: data.date, qr,
  hero: { label: t("receiptPdf.amountPaid"), value: data.amount },
  rows: [
    [t("receiptPdf.recipient"), data.recipientName], [t("receiptPdf.phone"), data.recipientPhone], [t("receiptPdf.reason"), data.reason],
    [t("receiptPdf.payment"), data.paymentMethod], [t("receipt.validatedBy"), data.validatedBy], [t("receiptPdf.validatedAt"), data.validatedAt],
  ],
  signatures: [t("receiptPdf.signRecipient"), t("receiptPdf.signCashier")],
  notes: [t("receiptPdf.expenseCopy")],
  qrText: t("receiptPdf.qrFind"),
});

export const salePdf = (t: TFunction, data: SaleReceiptData, qr: QrImage): ReceiptPdf => ({
  kind: "sale", shop: data, title: t("newSale.receipt.title"), number: data.receiptNumber, date: data.date, qr,
  hero: { label: t("common.total"), value: saleAmount(data, data.total) },
  rows: [
    [t("receiptPdf.customer"), data.customerName], [t("receiptPdf.phone"), data.customerPhone ?? ""], [t("receiptPdf.email"), data.customerEmail ?? ""],
    [t("receiptPdf.payment"), t(`payment.${data.paymentMethod}`, { defaultValue: data.paymentMethod })], [t("receiptPdf.agent"), data.salesPerson],
  ],
  items: {
    title: t("receiptPdf.items"),
    lines: data.items.map((item) => { const { unit, total } = saleItemTexts(data, item); return { name: item.name, detail: `${formatQuantity(item.quantity)} x ${unit}`, total }; }),
  },
  totals: [[t("newSale.receipt.subtotal"), saleAmount(data, data.subtotal)], [t("newSale.receipt.total"), saleAmount(data, data.total)]],
  notes: [data.receiptFooter || t("newSale.receipt.thanks"), t("newSale.receipt.noExchange"), t("newSale.receipt.noRefund")],
  qrText: "WhatsApp : +243 844 311 550",
});

export const transferPdf = (t: TFunction, shop: ShopIdentity, transfer: Transfer, qr: QrImage): ReceiptPdf => ({
  kind: "transfer", shop, title: t("transfers.slip.title"), number: transfer.number, date: formatDateTime(transfer.reviewedAt), qr,
  hero: { label: t("transfers.slip.to"), value: transfer.shopName },
  rows: [[t("transfers.slip.requestedBy"), transfer.requestedByName], [t("transfers.slip.approvedBy"), transfer.reviewedByName], [t("receiptPdf.description"), transfer.note]],
  items: { title: t("transfers.slip.items"), lines: transfer.items.map((item) => ({ name: item.name, detail: `${formatQuantity(item.quantity)} ${item.unit}` })) },
  notes: [t("receiptPdf.transferCopy")],
  qrText: t("receiptPdf.qrFind"),
});
