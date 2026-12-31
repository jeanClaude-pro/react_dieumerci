import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsPDF } from "jspdf";
import { MemoryRouter } from "react-router-dom";
import i18n from "../src/i18n";
import ReceiptFinder from "../src/components/receipts/ReceiptFinder";
import { buildEntryDocument } from "../src/printing/cashDocuments";
import { deliverPdf, drawReceipt, entryPdf, expensePdf, salePdf, transferPdf, type ReceiptPdf } from "../src/printing/receiptPdf";
import { createExpenseQr, createReferenceQr } from "../src/printing/receiptQr";
import type { Transfer } from "../src/stockTransfers/api";

const t = i18n.t;
const shop = { shopName: "ETS. DIEU MERCI", shopAddress: "Av Manono Coin Munama N°39, C. Kenya, Lubumbashi", shopNumber: "+243 977 771 421 / +243 853 549 102", shopRegistration: "RCCM: 14-A-017885" };
const entry = { shop, date: "30 déc. 2026, 10:15", receiptNumber: "ENTRY-1798129884323-A1B2C3", receivedFrom: { name: "Moke Ilunga", phone: "+243 990 000 001" }, description: "Avance", source: "Paiement Client", category: "Prêt", paymentMethod: "Espèces", amount: "1 250 000 FC", usdEquivalent: "$446.43", agent: "Awa", footer: ["Merci", "Garder"] };
const expense = { shop, date: "30 déc. 2026, 10:15", receiptNumber: "EXP-1798129884323-A1B2C3", reason: "Transport des colis", recipientName: "Kasongo", recipientPhone: "+243 990 000 002", paymentMethod: "Espèces", amount: "$120.00", validatedBy: "Patron", validatedAt: "30 déc. 2026, 10:20" };

/** Every string drawn, with its page and place. */
function drawn(data: ReceiptPdf) {
  const doc = new jsPDF({ unit: "mm", format: "a5" });
  const texts: { text: string; y: number }[] = [];
  const original = doc.text.bind(doc);
  vi.spyOn(doc, "text").mockImplementation(((value: string | string[], x: number, y: number, options?: object) => { texts.push(...[value].flat().map((text) => ({ text, y }))); return original(value, x, y, options); }) as typeof doc.text);
  drawReceipt(doc, data, null);
  return { doc, texts, all: texts.map(({ text }) => text).join("\n") };
}

beforeEach(async () => { await i18n.changeLanguage("fr"); });
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test("entry and expense PDFs carry every detail on one page", async () => {
  const money = drawn(entryPdf(t, entry, await createReferenceQr(entry.receiptNumber)));
  for (const text of ["ETS. DIEU MERCI", "Reçu d'entrée d'argent", entry.receiptNumber, "1 250 000 FC", "$446.43", "Moke Ilunga", "Paiement Client", "Awa", "Signature du remettant"]) expect(money.all).toContain(text);
  expect(money.doc.getNumberOfPages()).toBe(1);
  const out = drawn(expensePdf(t, expense, await createReferenceQr(expense.receiptNumber)));
  for (const text of ["Reçu de sortie de caisse", "$120.00", "Kasongo", "Transport des colis", "Patron", "Copie pour information"]) expect(out.all.replaceAll("\n", " ")).toContain(text);
  expect(out.doc.getNumberOfPages()).toBe(1);
});

test("the QR of an expense copy is never the code that hands the money over", async () => {
  await expect(createExpenseQr(`REF:${expense.receiptNumber}`)).rejects.toThrow();
  await expect(createReferenceQr("DEP:0123456789ABCDEF")).rejects.toThrow();
});

test("a long sale continues on other pages and stays above the foot of the page", async () => {
  const items = Array.from({ length: 40 }, (_, index) => ({ name: `Valise ${index} C12`, quantity: 2, price: 10, total: 20 }));
  const data = { ...shop, receiptFooter: "", customerName: "Client", items, subtotal: 800, total: 800, exchangeRate: 2800, paymentMethod: "cash", salesPerson: "Awa", date: "d", receiptNumber: "SALE-1" };
  const { doc, texts, all } = drawn(salePdf(t, data, await createReferenceQr("SALE-1")));
  expect(doc.getNumberOfPages()).toBeGreaterThan(1);
  for (const { name } of items) expect(all).toContain(name);
  expect(Math.max(...texts.map(({ y }) => y))).toBeLessThan(205);
});

test("a cash closing holds on one A4 page, signatures included", () => {
  const rows = (count: number): [string, string][] => Array.from({ length: count }, (_, index) => [`Ligne ${index}`, "$1,000.00"]);
  const page = { kind: "closing", shop, title: "Clôture de caisse", number: "2026-12-29", date: "d", hero: { label: "Comptée", value: "$1.00", note: "n" }, rows: rows(4), qrText: "", notes: ["Fin"], signatures: ["A", "B"],
    tables: [{ title: "T1", rows: rows(4), total: ["Total", "$1.00"] }, { title: "T2", rows: rows(2), total: ["Total", "$1.00"] }, { title: "T3", rows: rows(6), total: ["Total", "$1.00"] }, { title: "T4", rows: rows(9) }] } satisfies ReceiptPdf;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  drawReceipt(doc, page, null);
  expect(doc.getNumberOfPages()).toBe(1);
});

test("a transfer PDF never shows the stock", async () => {
  const transfer = { number: "TR-1", shopName: "Kasumbalesa", reviewedAt: "2026-12-30T08:00:00Z", requestedByName: "Awa", reviewedByName: "Patron", note: "", items: [{ product: "p", name: "Valise", unit: "pcs", quantity: 3, stockBefore: 987, stockAfter: 984 }] } as unknown as Transfer;
  const { all } = drawn(transferPdf(t, shop, transfer, await createReferenceQr("TR-1")));
  expect(all).toContain("3 pcs");
  expect(all).not.toMatch(/987|984/);
});

test("the printed entry receipt and its stub carry the same search code", async () => {
  const qr = await createReferenceQr(entry.receiptNumber);
  const { sections } = buildEntryDocument(t, entry, ["receipt", "stub"], "cashier", qr);
  for (const section of sections) expect(section.html).toContain(qr.dataUrl);
});

test("a phone shares the file; a computer, or a refusal, downloads it", async () => {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  const share = vi.fn(async () => undefined);
  const blob = new Blob(["%PDF"]);
  Object.assign(navigator, { canShare: () => true, share });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  expect(await deliverPdf(blob, "a.pdf", "A")).toBe("downloaded");
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  expect(await deliverPdf(blob, "a.pdf", "A")).toBe("shared");
  share.mockRejectedValueOnce(new DOMException("x", "AbortError"));
  expect(await deliverPdf(blob, "a.pdf", "A")).toBe("cancelled");
  share.mockRejectedValueOnce(new DOMException("x", "NotAllowedError"));
  expect(await deliverPdf(blob, "a.pdf", "A")).toBe("downloaded");
  expect(click).toHaveBeenCalledTimes(2);
});

test("a receipt is found by its number, then opened in its history; an unknown one says so", async () => {
  const bodies: unknown[] = [];
  let answer = () => Response.json({ receipt: { kind: "expense", id: "x", number: "EXP-1", date: "2026-12-02T10:00:00Z", businessDate: "2026-12-02", status: "validated", amountUSD: 10, enteredAmount: 28000, enteredCurrency: "FC", person: "Kasongo", description: "Transport", obsolete: true, paid: true } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => { bodies.push([url.replace(/^.*\/api/, ""), JSON.parse(String(init.body))]); return answer(); }));
  const actor = userEvent.setup();
  render(<MemoryRouter><ReceiptFinder onClose={() => undefined} /></MemoryRouter>);
  expect(screen.getByRole("button", { name: "Scanner un reçu" })).toBeEnabled();
  await actor.type(screen.getByLabelText("Numéro du reçu"), " EXP-1 {Enter}");
  expect(await screen.findByRole("heading", { name: "Sortie de caisse" })).toBeInTheDocument();
  expect(bodies).toEqual([["/receipts/lookup", { token: "EXP-1" }]]);
  for (const text of ["Kasongo", "Transport", "Argent remis", /n'est plus valable/, /28.000 FC/]) expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Ouvrir dans l'historique" })).toHaveAttribute("href", "/sortiehistory?date=2026-12-02&search=EXP-1");
  answer = () => Response.json({ code: "NOT_FOUND", message: "Aucun reçu ne correspond à ce code ou à ce numéro" }, { status: 404 });
  await actor.click(screen.getByRole("button", { name: "Chercher" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Aucun reçu ne correspond"));
  expect(screen.queryByRole("heading", { name: "Sortie de caisse" })).not.toBeInTheDocument();
});
