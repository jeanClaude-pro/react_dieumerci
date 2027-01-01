import type { jsPDF } from "jspdf";
import type { TFunction } from "i18next";
import { formatDateTime } from "../i18n/format";
import { request } from "../lib/request";
import type { PrintDocument } from "../printing/printDocument";
import { escapeHtml } from "../printing/html";
import { deliverPdf, loadLogo, type SendOutcome } from "../printing/receiptPdf";
import type { PublishedShop } from "../printing/shop";
import { pdfSafe } from "../utils/pdfText";

/** Records on each page, on paper as in the PDF. */
export const ROWS_PER_PAGE = 50;

export interface ReportColumn {
  label: string;
  /** Share of the width, beside the other columns. */
  width: number;
  align?: "right";
}

/** The list of a module for a period, as it is exported or printed: every record, not only the page on screen. */
export interface TableReport {
  /** Name of the file: letters, digits and dashes. */
  name: string;
  title: string;
  /** Period and filters in use. */
  subtitle: string;
  columns: ReportColumn[];
  rows: string[][];
  /** Worked out by the server over the whole period. */
  totals?: [label: string, value: string][];
}

interface PageOf<T> {
  rows: T[];
  hasNextPage: boolean;
}

/** Every record of a paginated list, in the order of the server, each one once. */
export async function fetchAllRows<T extends { _id: string }, A>(path: string, params: URLSearchParams, read: (answer: A) => PageOf<T>): Promise<{ rows: T[]; first: A }> {
  const rows = new Map<string, T>();
  let first: A | null = null;
  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams(params);
    query.set("page", String(page));
    query.set("export", "1");
    const { data } = await request<A>("GET", `${path}?${query}`);
    first ??= data;
    const answer = read(data);
    // A sale recorded meanwhile moves the others by one: none is written twice.
    for (const row of answer.rows) rows.set(row._id, row);
    if (!answer.hasNextPage || !answer.rows.length) return { rows: [...rows.values()], first };
  }
}

const pagesOf = (rows: string[][]) => {
  const pages: string[][][] = [];
  for (let index = 0; index < rows.length; index += ROWS_PER_PAGE) pages.push(rows.slice(index, index + ROWS_PER_PAGE));
  return pages.length ? pages : [[]];
};

// ------------------------------------------------------------------- PDF

type Rgb = readonly [number, number, number];
const INK: Rgb = [24, 32, 27];
const GREEN: Rgb = [36, 97, 63];
const MUTED: Rgb = [108, 106, 98];
const LINE: Rgb = [226, 222, 211];
const TINT: Rgb = [247, 245, 239];
const WHITE: Rgb = [255, 255, 255];
const M = 10;
const HEAD = 30;
const FOOT = 9;
const ROW = 4.72;
const SMALLEST = 5;

export function drawTableReport(doc: jsPDF, t: TFunction, shop: PublishedShop, report: TableReport, logo: string | null): void {
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const width = W - M * 2;
  const share = report.columns.reduce((sum, column) => sum + column.width, 0);
  const columns = report.columns.map((column) => ({ ...column, size: (column.width / share) * width }));
  const font = (size: number, color: Rgb, bold = false) => { doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size); doc.setTextColor(...color); };
  /** One line per record: what does not hold is cut, never written over its neighbour. */
  const cut = (text: string, room: number) => {
    let value = pdfSafe(text).replace(/\s+/g, " ").trim();
    if (doc.getTextWidth(value) <= room) return value;
    while (value && doc.getTextWidth(`${value}...`) > room) value = value.slice(0, -1);
    return `${value}...`;
  };

  const header = () => {
    let x = M;
    if (logo) { try { doc.addImage(logo, "JPEG", M, 7, 14, 14, "logo"); x += 17; } catch { /* decoration only */ } }
    font(12, INK, true);
    doc.text(cut(shop.shopName, 90), x, 12);
    font(7, MUTED);
    doc.text(cut(shop.shopAddress, 92), x, 16);
    doc.text(cut(shop.shopNumber, 92), x, 19.5);
    font(12, GREEN, true);
    doc.text(cut(report.title, 85), W - M, 12, { align: "right" });
    font(7.5, MUTED);
    doc.text(cut(report.subtitle, 85), W - M, 16.5, { align: "right" });
    doc.text(pdfSafe(t("exports.records", { count: report.rows.length })), W - M, 20, { align: "right" });
    doc.setDrawColor(...GREEN);
    doc.setLineWidth(0.6);
    doc.line(M, 23, W - M, 23);
  };
  const cells = (values: string[], y: number, size: number, color: Rgb, bold: boolean) => {
    font(size, color, bold);
    let x = M;
    columns.forEach((column, index) => {
      // A long number is written smaller rather than cut: it must stay readable.
      const room = column.size - 2;
      doc.setFontSize(size);
      const full = doc.getTextWidth(pdfSafe(values[index] ?? "").replace(/\s+/g, " ").trim());
      doc.setFontSize(full > room ? Math.max(SMALLEST, Math.floor((size * room * 10) / full) / 10) : size);
      const text = cut(values[index] ?? "", room);
      if (column.align === "right") doc.text(text, x + column.size - 1, y, { align: "right" });
      else doc.text(text, x + 1, y);
      x += column.size;
    });
  };

  const pages = pagesOf(report.rows);
  let y = HEAD;
  pages.forEach((rows, index) => {
    if (index) doc.addPage();
    header();
    y = HEAD;
    doc.setFillColor(...GREEN);
    doc.rect(M, y - 4, width, 5.4, "F");
    cells(columns.map((column) => column.label), y - 0.4, 7, WHITE, true);
    y += 5;
    rows.forEach((row, line) => {
      if (line % 2) { doc.setFillColor(...TINT); doc.rect(M, y - 3.4, width, ROW, "F"); }
      cells(row, y, 7, INK, false);
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.1);
      doc.line(M, y + 1.3, W - M, y + 1.3);
      y += ROW;
    });
    if (!rows.length) { font(9, MUTED); doc.text(pdfSafe(t("exports.empty")), W / 2, y + 6, { align: "center" }); y += 12; }
  });

  if (report.totals?.length) {
    const needed = report.totals.length * 5 + 6;
    if (y + needed > H - FOOT - 3) { doc.addPage(); header(); y = HEAD; }
    y += 2;
    doc.setFillColor(...TINT);
    doc.rect(W - M - 90, y - 1, 90, needed - 3, "F");
    y += 3.5;
    for (const [label, value] of report.totals) {
      font(8.5, MUTED);
      doc.text(cut(label, 52), W - M - 87, y);
      font(9, INK, true);
      doc.text(pdfSafe(value), W - M - 3, y, { align: "right" });
      y += 5;
    }
  }

  const count = doc.getNumberOfPages();
  const printed = pdfSafe(t("exports.printedAt", { date: formatDateTime(new Date()) }));
  for (let page = 1; page <= count; page += 1) {
    doc.setPage(page);
    font(7, MUTED);
    doc.text(printed, M, H - 5);
    doc.text(pdfSafe(t("common.page", { page, pages: count })), W - M, H - 5, { align: "right" });
  }
}

/** Built and delivered like every other PDF: shared on a phone, downloaded on a computer. */
export async function sendTableReport(t: TFunction, shop: PublishedShop, report: TableReport): Promise<SendOutcome> {
  const [{ jsPDF: Pdf }, logo] = await Promise.all([import("jspdf"), loadLogo()]);
  const doc = new Pdf({ unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: report.title, author: shop.shopName });
  drawTableReport(doc, t, shop, report, logo);
  return deliverPdf(doc.output("blob"), `${report.name}.pdf`, report.title);
}

// ----------------------------------------------------------------- paper

/** The same list for the print dialog: one sheet of 50 records after the other. */
export function buildTableDocument(t: TFunction, shop: PublishedShop, report: TableReport): PrintDocument {
  const pages = pagesOf(report.rows);
  const share = report.columns.reduce((sum, column) => sum + column.width, 0);
  const cls = (index: number) => (report.columns[index].align === "right" ? ' class="num"' : "");
  const totals = report.totals?.length
    ? `<dl class="list-totals">${report.totals.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>` : "";
  return {
    title: report.title,
    format: "a4",
    sections: pages.map((rows, page) => ({
      id: `page-${page + 1}`,
      html: `<div class="list-sheet">
        <header><div><strong>${escapeHtml(shop.shopName)}</strong><span>${escapeHtml(shop.shopAddress)}</span><span>${escapeHtml(shop.shopNumber)}</span></div>
          <div><strong>${escapeHtml(report.title)}</strong><span>${escapeHtml(report.subtitle)}</span><span>${escapeHtml(t("exports.records", { count: report.rows.length }))} · ${escapeHtml(t("common.page", { page: page + 1, pages: pages.length }))}</span></div></header>
        <table><colgroup>${report.columns.map((column) => `<col style="width:${((column.width / share) * 100).toFixed(2)}%">`).join("")}</colgroup>
          <thead><tr>${report.columns.map((column, index) => `<th${cls(index)}>${escapeHtml(column.label)}</th>`).join("")}</tr></thead>
          <tbody>${rows.map((row) => `<tr>${row.map((cell, index) => `<td${cls(index)}>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>
        ${rows.length ? "" : `<p>${escapeHtml(t("exports.empty"))}</p>`}
        ${page === pages.length - 1 ? totals : ""}
      </div>`,
    })),
  };
}
