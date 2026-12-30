import type { TFunction } from "i18next";
import { formatDateTime, formatNumber, formatUSD } from "../i18n/format";
import { escapeHtml } from "../printing/html";
import type { PrintDocument } from "../printing/printDocument";
import type { ReceiptPdf } from "../printing/receiptPdf";
import { line, pair, shopHeader, thermalPage, type ShopIdentity } from "../printing/receiptParts";
import type { ClosingDetail, DayReport } from "./api";
import { longDay, signedUSD } from "./format";

type Row = [label: string, value: string];

/** The lines of the day's report, named as on the reports page. Nothing is computed here. */
export function reportLines(t: TFunction, report: DayReport) {
  const net: { sign: "" | "+" | "−"; label: string; count?: number; value: string }[] = [
    { sign: "", label: t("reports.bridge.opening"), value: formatUSD(report.openingCash) },
    { sign: "+", label: t("reports.kpi.revenue"), count: report.totalSales, value: formatUSD(report.totalRevenue) },
    { sign: "+", label: t("reports.kpi.entries"), count: report.entryCount, value: formatUSD(report.totalEntries) },
    { sign: "−", label: t("reports.kpi.expenses"), count: report.validatedExpenseCount, value: formatUSD(report.totalValidatedExpenses) },
  ];
  const others: Row[] = [
    [t("reports.kpi.sales"), formatNumber(report.totalSales, 0)],
    [t("reports.kpi.averageTicketLabel"), formatUSD(report.averageTicket)],
    [t("reports.kpi.units"), formatNumber(report.unitsSold, 3)],
    [t("reports.kpi.customers"), formatNumber(report.totalCustomers, 0)],
  ];
  const payments = report.paymentMethods.map((row): Row => [`${t(`payment.${row._id || "other"}`, { defaultValue: row._id || t("payment.other") })} (${row.count})`, formatUSD(row.amount)]);
  return { net, others, payments };
}

/** One content for the paper and the PDF, so that they can never disagree. */
function content(t: TFunction, { reported: closing, report }: ClosingDetail) {
  const { breakdown: part } = closing;
  const { net, others, payments } = reportLines(t, report);
  const unexplained = Math.round((closing.normalizedPhysicalCashUSD - closing.expectedPhysicalCashUSD) * 100) / 100;
  const destination = closing.carryForwardStatus === "carried_forward" ? t("cashClosing.document.toDay", { date: longDay(closing.carryForwardBusinessDate!) })
    : t(closing.carryForwardStatus === "withdrawn" ? "cashClosing.document.taken" : "cashClosing.document.undecided");
  const people: Row[] = [
    [t("cashClosing.document.countedBy"), `${closing.declaredByName} · ${formatDateTime(closing.submittedAt)}`],
    [t("cashClosing.document.validatedBy"), `${closing.validatedByName} · ${formatDateTime(closing.validatedAt)}`],
    [t("cashClosing.document.destination"), destination],
    ...(closing.observations ? [[t("cashClosing.observations"), closing.observations] as Row] : []),
  ];
  const tables: NonNullable<ReceiptPdf["tables"]> = [
    { title: t("cashClosing.reportOfDay"), rows: net.map(({ sign, label, count, value }): Row => [`${sign ? `${sign} ` : ""}${label}${count === undefined ? "" : ` (${count})`}`, value]), total: [t("cashClosing.netCash"), formatUSD(report.netCash)] },
    { title: t("cashClosing.document.result"), rows: [[t("cashClosing.document.counted"), formatUSD(closing.normalizedPhysicalCashUSD)], [`− ${t("cashClosing.netCash")}`, formatUSD(closing.theoreticalNetCashUSD)]],
      total: [t("cashClosing.discrepancy"), signedUSD(closing.discrepancyUSD)] },
    { title: t("cashClosing.detail.drawer"), rows: [
      [t("cashClosing.opening"), formatUSD(part.opening.usd)],
      [`+ ${t("cashClosing.detail.cashSales")}`, formatUSD(part.cashSales.usd)],
      [`+ ${t("cashClosing.detail.cashEntries")}`, formatUSD(part.cashEntries.usd)],
      [`− ${t("cashClosing.detail.cashExpenses")}`, formatUSD(part.cashExpenses.usd)],
      ...(closing.rateValuationUSD ? [[t("cashClosing.rateValuation"), signedUSD(closing.rateValuationUSD)] as Row] : []),
      [t("cashClosing.expected"), formatUSD(closing.expectedPhysicalCashUSD)],
    ], total: [t("cashClosing.unexplained"), signedUSD(unexplained)] },
    { title: t("cashClosing.reportMore"), rows: [...others, ...payments] },
  ];
  return { closing, people, tables, outcome: t(`cashClosing.outcome.${closing.outcome}`), signatures: [t("cashClosing.document.signCounter"), t("cashClosing.document.signAdmin")] };
}

/** On the shop's 80 mm printer, with the header of every receipt. */
export function buildClosingDocument(t: TFunction, shop: ShopIdentity, detail: ClosingDetail): PrintDocument {
  const { closing, people, tables, outcome, signatures } = content(t, detail);
  const rows = (list: Row[]) => list.map(([label, value]) => pair("detail-row", label, value)).join("");
  const html = `${shopHeader(shop, t("receipt.tel"))}
      <div class="title-bar is-strong">${escapeHtml(t("cashClosing.document.title"))}</div>
      <div class="receipt-info shop-details"><div>${escapeHtml(longDay(closing.businessDate))}</div>${people.map(([label, value]) => line(label, value)).join("")}</div>
      ${tables.map((table) => `<div class="title-bar">${escapeHtml(table.title)}</div>${rows(table.rows)}${table.total ? `<div class="total-section">${pair("total-row", ...table.total)}</div>` : ""}`).join("")}
      <div class="box is-centered">${escapeHtml(outcome)}</div>
      ${signatures.map((label) => `<div class="box" style="min-height:16mm">${escapeHtml(label)}</div>`).join("")}
      <div class="footer">${escapeHtml(t("cashClosing.document.footer"))}</div>`;
  return { title: `${t("cashClosing.document.title")} ${closing.businessDate}`, format: "thermal", sections: [{ id: "closing", html: thermalPage(html, { large: true }) }] };
}

export function closingPdf(t: TFunction, shop: ShopIdentity, detail: ClosingDetail): ReceiptPdf {
  const { closing, people, tables, outcome, signatures } = content(t, detail);
  return {
    kind: "closing", format: "a4", shop, title: t("cashClosing.document.title"), number: closing.businessDate, date: longDay(closing.businessDate),
    hero: { label: t("cashClosing.document.counted"), value: formatUSD(closing.normalizedPhysicalCashUSD), note: `${t("cashClosing.discrepancy")} : ${signedUSD(closing.discrepancyUSD)} · ${outcome}` },
    rows: people, tables, signatures, notes: [t("cashClosing.document.footer")], qrText: "",
  };
}
