import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsPDF } from "jspdf";
import { useState } from "react";
import PeriodPicker from "../src/components/inventory/PeriodPicker";
import { buildTableDocument, drawTableReport, fetchAllRows, type TableReport } from "../src/exports/tableReport";
import { usePeriodRange } from "../src/hooks/usePeriodRange";
import i18n from "../src/i18n";
import { openingReason } from "../src/cashClosing/opening";
import { CashBridge } from "../src/pages/analytics/ReportParts";
import { buildEntryDocument } from "../src/printing/cashDocuments";
import { createEntryQr } from "../src/printing/receiptQr";
import type { PublishedShop } from "../src/printing/shop";
import type { PeriodRange, PeriodSelection } from "../src/utils/dashboardPeriod";

const shop = { shopName: "ETS. DIEU MERCI", shopAddress: "Avenue", shopNumber: "099" } as PublishedShop;
const t = i18n.t.bind(i18n);

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-24T08:00:00Z") }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

// --------------------------------------------------------------- calendar

let chosen: PeriodRange | null;
function Period({ all }: { all?: boolean }) {
  const [value, setValue] = useState<PeriodSelection>({ unit: "day", date: "" });
  const range = usePeriodRange(value);
  chosen = range;
  return <PeriodPicker value={value} onChange={setValue} range={range} all={all} />;
}
const calendar = async (actor: ReturnType<typeof userEvent.setup>) => {
  await actor.click(screen.getByRole("button", { name: /Ouvrir le calendrier/ }));
  return within(screen.getByRole("dialog", { name: "Calendrier" }));
};

test("the calendar opens on today; a day, a week, a month or a year is one press", async () => {
  const actor = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(<Period />);
  expect(chosen).toEqual({ from: "2026-12-24", to: "2026-12-24" });
  expect(screen.getByRole("button", { name: "Période suivante" })).toBeDisabled();
  let open = await calendar(actor);
  expect(open.getByRole("button", { name: /25 décembre 2026/ })).toBeDisabled();
  await actor.click(open.getByRole("button", { name: /mercredi 9 décembre 2026/ }));
  expect(chosen).toEqual({ from: "2026-12-09", to: "2026-12-09" });
  await actor.click(screen.getByRole("radio", { name: "Semaine" }));
  expect(chosen).toEqual({ from: "2026-12-07", to: "2026-12-13" });
  await actor.click(screen.getByRole("radio", { name: "Mois" }));
  open = await calendar(actor);
  await actor.click(open.getByRole("button", { name: "février 2026" }));
  expect(chosen).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  await actor.click(screen.getByRole("radio", { name: "Année" }));
  open = await calendar(actor);
  await actor.click(open.getByRole("button", { name: "2025" }));
  expect(chosen).toEqual({ from: "2025-01-01", to: "2025-12-31" });
  await actor.click(screen.getByRole("button", { name: "Aujourd'hui" }));
  expect(chosen).toEqual({ from: "2026-12-24", to: "2026-12-24" });
  expect(screen.queryByRole("radio", { name: "Tout" })).toBeNull();
});

// ---------------------------------------------------------------- exports

const report = (count: number): TableReport => ({
  name: "ventes", title: "Historique des ventes", subtitle: "24 décembre 2026",
  columns: [{ label: "N°", width: 20 }, { label: "Client", width: 40 }, { label: "Montant", width: 20, align: "right" }],
  rows: Array.from({ length: count }, (_, index) => [`V-${index + 1}`, "Alice <b>", "$1.00"]),
  totals: [["Total", "$120.00"]],
});

test.each([[0, 1], [50, 1], [51, 2], [120, 3]])("%i records: %i sheets of 50 at most, on paper as in the PDF", (count, pages) => {
  const sections = buildTableDocument(t, shop, report(count)).sections;
  expect(sections).toHaveLength(pages);
  const rows = sections.map(({ html }) => new DOMParser().parseFromString(html, "text/html").querySelectorAll("tbody tr").length);
  expect(rows).toEqual(Array.from({ length: pages }, (_, page) => Math.min(50, count - page * 50)));
  expect(sections.filter(({ html }) => html.includes("list-totals"))).toHaveLength(1);
  expect(sections[0].html).not.toContain("<b>");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const written: number[] = [];
  const text = doc.text.bind(doc);
  doc.text = ((value: string, ...rest: [number, number]) => { if (/^V-\d+$/.test(String(value))) written.push(doc.getCurrentPageInfo().pageNumber); return text(value, ...rest); }) as typeof doc.text;
  drawTableReport(doc, t, shop, report(count), null);
  for (let page = 1; page <= pages; page += 1) expect(written.filter((one) => one === page)).toHaveLength(Math.max(0, Math.min(50, count - (page - 1) * 50)));
  expect(written).toHaveLength(count);
});

test("an export reads every page of the server and writes no record twice", async () => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const query = new URL(url).searchParams;
    asked.push(`${query.get("page")}/${query.get("export")}/${query.get("status")}`);
    // A sale recorded between the two readings moves "b" to the second page.
    return Response.json(query.get("page") === "1" ? { data: [{ _id: "a" }, { _id: "b" }], more: true, total: 3 } : { data: [{ _id: "b" }, { _id: "c" }], more: false });
  }));
  const { rows, first } = await fetchAllRows<{ _id: string }, { data: { _id: string }[]; more: boolean; total: number }>("/sales", new URLSearchParams({ status: "completed" }), (answer) => ({ rows: answer.data, hasNextPage: answer.more }));
  await waitFor(() => expect(rows.map((row) => row._id)).toEqual(["a", "b", "c"]));
  expect(asked).toEqual(["1/1/completed", "2/1/completed"]);
  expect(first.total).toBe(3);
});

// --------------------------------------------------------------- two papers

test("an entry prints two different papers carrying the same code; an old entry has none", async () => {
  const data = { shop, date: "d", receiptNumber: "ENTRY-1", receivedFrom: { name: "Alice", phone: "+243" }, source: "Espèces", category: "Autre", paymentMethod: "cash", amount: "$75.00", agent: "Awa", footer: ["Merci"] } as Parameters<typeof buildEntryDocument>[1];
  const qr = await createEntryQr("ENT:0123456789ABCDEF");
  const { sections } = buildEntryDocument(t, data, ["receipt", "stub"], undefined, qr, true);
  const [client, cashier] = sections.map(({ html }) => new DOMParser().parseFromString(html, "text/html"));
  expect(sections.map((section) => [section.id, section.requiresQr])).toEqual([["receipt", true], ["stub", true]]);
  const code = (page: Document) => page.querySelector(".receipt-qr img")!.getAttribute("src");
  expect(code(client)).toBe(code(cashier));
  expect(client.querySelector(".cashier-band")).toBeNull();
  expect(cashier.querySelector(".cashier-band")!.textContent).toContain("$75.00");
  expect(cashier.querySelector("[class*=sign]")).not.toBeNull();
  await expect(createEntryQr("DEP:0123456789ABCDEF")).rejects.toThrow();
});

test("a long number is written smaller, never cut, in the PDF", () => {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const written: string[] = [];
  const text = doc.text.bind(doc);
  doc.text = ((value: string, ...rest: [number, number]) => { written.push(String(value)); return text(value, ...rest); }) as typeof doc.text;
  const number = "SALE-1798806061567-ZXJAP";
  drawTableReport(doc, t, shop, { ...report(0), columns: [{ label: "N°", width: 32 }, { label: "Articles", width: 110 }], rows: [[number, "x"]] }, null);
  expect(written).toContain(number);
});

test("a day that starts at zero says it, and who decided it", () => {
  const opening = { state: "not_carried" as const, closingDate: "2026-12-23", by: "Patron" };
  render(<CashBridge cash={{ opening: 0, openingReason: openingReason(t, opening), revenue: 40, entries: 0, expenses: 0, netCash: 40 }} />);
  const [first] = screen.getAllByRole("listitem");
  expect(first).toHaveTextContent(/Caisse de départ.*Caisse du 23 déc\. 2026 non reportée, décidé par Patron : la journée commence à \$0\.00.*\$0\.00$/);
  expect(openingReason(t, { ...opening, state: "put_aside", destinationDate: "2026-12-28" })).toContain("reportée au 28 déc. 2026");
  expect(openingReason(t, null)).toBe("");
});
