import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import PrintSettings from "../src/components/printing/PrintSettings";
import i18n from "../src/i18n";
import { buildEntryDocument, buildExpenseDocument } from "../src/printing/cashDocuments";
import { fitPagesToContent, renderPrintHtml, type PrintDocument } from "../src/printing/printDocument";
import { PrintError } from "../src/printing/printErrors";
import { DEFAULT_PRINT_PREFERENCES, loadPrintPreferences, normalizePrintPreferences, PRINT_PREFERENCES_KEY } from "../src/printing/printPreferences";
import { printDocument } from "../src/printing/printService";
import { createExpenseQr, createReceiptQr, QR_SIZE_MM, renderQr } from "../src/printing/receiptQr";
import { buildSaleDocument, type SaleReceiptData } from "../src/printing/saleDocuments";
import { allowImages, controlPrintFrames } from "./helpers/printFrames";

const t = i18n.t.bind(i18n);
const TOKEN = `EDM1:${"aB3_-".repeat(8)}xyz`;
const prefs = DEFAULT_PRINT_PREFERENCES;
const shop = { shopName: "ETS. DIEU MERCI", shopAddress: "Av Manono", shopNumber: "+243 1", shopRegistration: "RCCM: 14-A" };
const festive = { enabled: true, start: "2026-11-10", end: "2027-01-15", title: "★ JOYEUX NOËL ★", subtitle: "", wishes: "Nos vœux", year: "2027", message: "<b>Merci</b>" };
const sale: SaleReceiptData = {
  ...shop, receiptFooter: "", customerName: "Alice", customerPhone: "+243 99",
  items: [{ name: "Savon", quantity: 3, total: 6, priceUSD: 2, priceFC: 5700, enteredCurrency: "FC", enteredPrice: 5700, exchangeRate: 2850 }],
  subtotal: 6, total: 6, paymentMethod: "cash", salesPerson: "Jean", date: "19/12/2026 10:00", receiptNumber: "SALE-1",
};
const parse = (source: PrintDocument, preferences = prefs) => new DOMParser().parseFromString(renderPrintHtml(source, preferences), "text/html");
const ids = (doc: Document) => [...doc.querySelectorAll<HTMLElement>("[data-print-section]")].map((node) => node.dataset.printSection);
const simple = (id = "report"): PrintDocument => ({ title: "T", format: "a4", sections: [{ id, html: "<p>x</p>" }] });

let frames: ReturnType<typeof controlPrintFrames>;
let key = 0;
const nextKey = () => `job-${++key}`;

beforeEach(() => { frames = controlPrintFrames(); allowImages(); localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.querySelectorAll("iframe").forEach((frame) => frame.remove()); });

describe("sale documents", () => {
  it("puts the customer receipt first and the stub second, each on its own page", async () => {
    const doc = parse(buildSaleDocument(t, sale, await createReceiptQr(TOKEN), "both"));
    expect(ids(doc)).toEqual(["receipt", "stub"]);
    expect(doc.querySelector("style")!.textContent).toMatch(/\.print-section \+ \.print-section \{ break-before: page;/);
    expect(doc.body.lastElementChild!.getAttribute("data-print-section")).toBe("stub");
  });

  it("prints the same token on both documents, and nothing but that token", async () => {
    const qr = await createReceiptQr(TOKEN);
    const codes = [...parse(buildSaleDocument(t, sale, qr, "both")).querySelectorAll(".receipt-qr img")].map((image) => image.getAttribute("src"));
    expect(codes).toEqual([qr.dataUrl, qr.dataUrl]);
    expect(qr.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect((await createReceiptQr(TOKEN.replace("xyz", "xyw"))).dataUrl).not.toBe(qr.dataUrl);
  });

  it("offers the receipt alone and the stub alone", async () => {
    const qr = await createReceiptQr(TOKEN);
    expect(ids(parse(buildSaleDocument(t, sale, qr, "receipt")))).toEqual(["receipt"]);
    expect(ids(parse(buildSaleDocument(t, sale, qr, "stub")))).toEqual(["stub"]);
  });

  it("keeps USD amounts and the exact FC price that was entered", async () => {
    const qr = await createReceiptQr(TOKEN);
    const text = parse(buildSaleDocument(t, sale, qr, "receipt")).body.textContent!.replace(/\s/g, " ");
    expect(text).toContain("3 x 2.00$ / 5 700FC = 6.00$ / 17 100FC");
    // Historical sale: its own rate applies, not today's.
    const old = { ...sale, exchangeRate: 2000, items: [{ name: "X", quantity: 2, total: 6, price: 3 }] };
    expect(parse(buildSaleDocument(t, old, qr, "receipt")).body.textContent!.replace(/\s/g, " ")).toContain("2 x 3.00$ / 6 000FC = 6.00$ / 12 000FC");
  });

  it("escapes names typed by users", async () => {
    const evil = `<img src=x onerror="alert(1)">`;
    const doc = parse(buildSaleDocument(t, { ...sale, customerName: evil, shopName: evil, items: [{ ...sale.items[0], name: evil }] }, await createReceiptQr(TOKEN), "both"));
    expect(doc.querySelector("[onerror]")).toBeNull();
    expect(doc.body.textContent).toContain(evil);
  });

  it("renders every line of a long receipt, without splitting a line between pages", async () => {
    const items = Array.from({ length: 150 }, (_, index) => ({ ...sale.items[0], name: `Article ${index}` }));
    const doc = parse(buildSaleDocument(t, { ...sale, items }, await createReceiptQr(TOKEN), "both"));
    expect(doc.querySelectorAll('[data-print-section="receipt"] .item-row')).toHaveLength(150);
    expect(doc.querySelectorAll('[data-print-section="stub"] .item-row')).toHaveLength(150);
    const css = doc.querySelector("style")!.textContent!;
    expect(css).toMatch(/\.item-row \{[^}]*break-inside: avoid/);
    expect(css).toMatch(/\.receipt-qr \{[^}]*break-inside: avoid/);
    expect(css).not.toMatch(/ellipsis/);
  });
});

describe("cash documents and the seasonal greeting", () => {
  const entry = { shop, date: "d", receiptNumber: "ENTRY-1", receivedFrom: { name: "Bob", phone: "1" }, source: "S", category: "C", paymentMethod: "cash", amount: "$5.00", agent: "Jean", footer: ["Merci", "Garder"] };

  it("puts the greeting after the payment and before the footer, on customer receipts only", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-15T21:59:00Z") }); // last minute of the last day
    const entryToday = { ...entry, shop: { ...shop, festive } };
    const expense = { shop: entryToday.shop, date: "d", receiptNumber: "E-1", reason: "R", recipientName: "P", recipientPhone: "1", paymentMethod: "cash", amount: "$1", validatedBy: "A", validatedAt: "d" };
    const documents = [buildEntryDocument(t, entryToday, ["receipt", "stub"]), buildEntryDocument(t, entryToday, ["receipt"], "history"), buildExpenseDocument(t, expense), buildSaleDocument(t, { ...sale, festive }, await createReceiptQr(TOKEN), "both")];
    for (const source of documents) {
      const doc = parse(source);
      const greetings = doc.querySelectorAll(".festive-greeting");
      expect(greetings).toHaveLength(1);
      expect(greetings[0].textContent).toContain("<b>Merci</b>"); // text, never markup
      expect(greetings[0].closest("[data-print-section]")!.getAttribute("data-print-section")).toBe("receipt");
      expect(greetings[0].nextElementSibling!.className).toBe("footer");
      expect(greetings[0].compareDocumentPosition(doc.querySelector(".total-section")!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    }
    vi.setSystemTime(new Date("2027-01-15T22:00:00Z")); // midnight in Lubumbashi
    const qr = await createReceiptQr(TOKEN);
    for (const source of [buildEntryDocument(t, entryToday, ["receipt"]), buildExpenseDocument(t, expense), buildSaleDocument(t, { ...sale, festive }, qr, "both")]) expect(parse(source).querySelector(".festive-greeting")).toBeNull();
  });

  it("prints the cash-in receipt then its stub", () => {
    expect(ids(parse(buildEntryDocument(t, entry, ["receipt", "stub"])))).toEqual(["receipt", "stub"]);
  });
});

describe("layout", () => {
  it("separates the paper width from the printable width, and leaves the page length to the driver", () => {
    const thermal = renderPrintHtml({ ...simple(), format: "thermal" }, prefs);
    expect(thermal).toMatch(/\.print-section \{ width: 100%; max-width: 80mm; \}/);
    expect(thermal).toMatch(/\.thermal \{ width: 100%; max-width: 72mm;/);
    expect(thermal).toContain("@page { margin: 0; }");
    expect(thermal).not.toMatch(/@page[^}]*size/);
  });

  it("keeps A4 reports in A4, without any receipt dimension", () => {
    const html = renderPrintHtml(simple(), prefs);
    expect(html).toContain("@page { size: A4; margin: 14mm; }");
    expect(html).not.toMatch(/72mm|80mm|Courier/);
  });

  it("fits one page to each document when asked", () => {
    const doc = parse({ ...simple("receipt"), format: "thermal", sections: [{ id: "receipt", html: "a" }, { id: "stub", html: "b" }] });
    doc.querySelectorAll<HTMLElement>("[data-print-section]").forEach((section, index) => {
      section.getBoundingClientRect = () => ({ height: index ? 100 : 960 }) as DOMRect;
    });
    fitPagesToContent(doc, prefs);
    const css = doc.querySelector("style[data-fit-pages]")!.textContent;
    expect(css).toContain("@page doc-receipt { size: 80mm 256mm;");
    expect(css).toContain("@page doc-stub { size: 80mm 81mm;"); // never wider than tall
  });

  it("prints every QR code at 30.8 mm, on the sale receipt, its stub and both papers of the expense, on any paper", async () => {
    expect(QR_SIZE_MM).toBeCloseTo(30.8, 1);
    const saleQr = await createReceiptQr(TOKEN);
    const expenseQr = await createExpenseQr("DEP:0123456789ABCDEF");
    const testQr = await renderQr(`TEST:${"0".repeat(43)}`); // the test print
    const dots = (QR_SIZE_MM * 203) / 25.4;
    for (const { modules } of [saleQr, expenseQr, testQr]) expect(dots / modules).toBeCloseTo(6, 6); // sharp edges
    const data = { shop, date: "d", receiptNumber: "E", reason: "R", recipientName: "P", recipientPhone: "1", paymentMethod: "cash", amount: "$1", validatedBy: "A", validatedAt: "d" };
    for (const paperWidth of [80, 58] as const) {
      const preferences = normalizePrintPreferences({ paperWidth, printableWidth: 1, margin: 9 }); // the narrowest possible
      expect(preferences.printableWidth - 2 * preferences.margin).toBeGreaterThan(QR_SIZE_MM);
      const codes = [buildSaleDocument(t, sale, saleQr, "both"), buildExpenseDocument(t, data, expenseQr)]
        .flatMap((source) => [...parse(source, preferences).querySelectorAll<HTMLElement>(".receipt-qr img")]);
      expect(codes.map((code) => [code.style.width, code.style.height])).toEqual(Array(4).fill(["30.78mm", "30.78mm"]));
    }
  });
});

describe("preferences", () => {
  it("bounds stored values and survives damaged storage", () => {
    expect(normalizePrintPreferences({ paperWidth: 58, printableWidth: 500, margin: -3 }))
      .toMatchObject({ paperWidth: 58, printableWidth: 54, margin: 0, saleDocuments: "both" });
    localStorage.setItem(PRINT_PREFERENCES_KEY, "{broken");
    expect(loadPrintPreferences()).toEqual(DEFAULT_PRINT_PREFERENCES);
  });

  it("ignores a QR size saved on a till before, and keeps its other settings", () => {
    localStorage.setItem(PRINT_PREFERENCES_KEY, JSON.stringify({ ...DEFAULT_PRINT_PREFERENCES, qrSize: 42, qrSizeVersion: 2, margin: 2, pageLength: "fit" }));
    expect(loadPrintPreferences()).toEqual({ ...DEFAULT_PRINT_PREFERENCES, margin: 2, pageLength: "fit" });
  });
});

describe("print service", () => {
  const saleJob = async (selection: "both" | "receipt" = "both") => buildSaleDocument(t, sale, await createReceiptQr(TOKEN), selection);

  it("opens one dialog for the receipt then one for the stub, without a popup or a network call", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null); // a blocked popup
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("offline"));
    vi.stubGlobal("fetch", fetchMock);
    const phases: string[] = [];
    await expect(printDocument(await saleJob(), { key: nextKey(), onPhase: (phase, sections) => phases.push(`${phase}:${sections}`) })).resolves.toBe("closed");
    expect(frames.printed).toEqual([["receipt"], ["stub"]]);
    expect(phases).toEqual(["preparing:receipt,stub", "dialog:receipt", "dialog:stub"]);
    expect(open).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("opens the stub's dialog only once the receipt's dialog has closed", async () => {
    let close!: () => void;
    frames.onPrint = (win) => { close = () => win.dispatchEvent(new Event("afterprint")); };
    const job = printDocument(await saleJob(), { key: nextKey() });
    await vi.waitFor(() => expect(frames.printed).toEqual([["receipt"]]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(frames.printed).toEqual([["receipt"]]);
    close();
    await vi.waitFor(() => expect(frames.printed).toEqual([["receipt"], ["stub"]]));
    close();
    await job;
  });

  it("opens no dialog at all when the stub is not printable", async () => {
    const source = await saleJob();
    const job = printDocument({ ...source, sections: [source.sections[0], { ...source.sections[1], html: "<p>x</p>" }] }, { key: nextKey() });
    await expect(job).rejects.toMatchObject({ code: "qr-missing" });
    expect(frames.printed).toEqual([]);
  });

  it("waits for a slow QR decode before opening the dialog", async () => {
    let release!: () => void;
    allowImages({ decode: () => new Promise<void>((resolve) => { release = resolve; }) });
    const job = printDocument(await saleJob("receipt"), { key: nextKey() });
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(frames.printed).toEqual([]);
    release();
    await job;
    expect(frames.printed).toHaveLength(1);
  });

  it("works in browsers without HTMLImageElement.decode()", async () => {
    allowImages({ decode: undefined });
    await expect(printDocument(await saleJob(), { key: nextKey() })).resolves.toBe("closed");
  });

  it.each([
    ["fails to decode", { decode: () => Promise.reject(new Error("broken")) }],
    ["has no dimensions", { size: 0 }],
  ])("never prints a receipt whose QR %s", async (_name, images) => {
    allowImages(images);
    await expect(printDocument(await saleJob(), { key: nextKey() })).rejects.toMatchObject({ code: "qr-invalid" });
    expect(frames.printed).toEqual([]);
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("never prints a receipt or a stub without its QR, or with two different ones", async () => {
    const source = await saleJob();
    const noQr = { ...source, sections: [source.sections[0], { ...source.sections[1], html: "<p>stub</p>" }] };
    await expect(printDocument(noQr, { key: nextKey() })).rejects.toMatchObject({ code: "qr-missing" });
    const other = buildSaleDocument(t, sale, await createReceiptQr(TOKEN.replace("xyz", "xyw")), "stub");
    await expect(printDocument({ ...source, sections: [source.sections[0], other.sections[0]] }, { key: nextKey() })).rejects.toMatchObject({ code: "qr-invalid" });
    expect(frames.printed).toEqual([]);
  });

  it("rejects an absent or malformed token before preparing anything", async () => {
    await expect(createReceiptQr(undefined)).rejects.toMatchObject({ code: "qr-missing" });
    await expect(createReceiptQr("https://example.com")).rejects.toMatchObject({ code: "qr-invalid" });
  });

  it("drops the decorative logo when it cannot load, and still prints", async () => {
    allowImages({ failing: "logo.jpeg" });
    await expect(printDocument(await saleJob("receipt"), { key: nextKey() })).resolves.toBe("closed");
    expect(frames.printed).toHaveLength(1);
  });

  it("stops after a bounded time when the document never becomes ready", async () => {
    allowImages({ decode: () => new Promise(() => undefined) });
    await expect(printDocument(await saleJob("receipt"), { key: nextKey(), readinessTimeoutMs: 80 })).rejects.toMatchObject({ code: "not-ready" });
    expect(frames.printed).toEqual([]);
  });

  it("joins a repeated request and runs different documents one after the other", async () => {
    const source = await saleJob("receipt");
    const same = nextKey();
    await Promise.all([printDocument(source, { key: same }), printDocument(source, { key: same }), printDocument(simple(), { key: nextKey() })]);
    expect(frames.printed).toEqual([["receipt"], ["report"]]);
    await printDocument(source, { key: same }); // allowed again once finished
    expect(frames.printed).toHaveLength(3);
  });

  it("keeps working after a failed job", async () => {
    await expect(printDocument({ ...simple(), sections: [] }, { key: nextKey() })).rejects.toBeInstanceOf(PrintError);
    await expect(printDocument(simple(), { key: nextKey() })).resolves.toBe("closed");
  });

  it("reports a dialog the browser refuses to open", async () => {
    frames.onPrint = () => { throw new Error("blocked"); };
    await expect(printDocument(simple(), { key: nextKey() })).rejects.toMatchObject({ code: "dialog-failed" });
  });

  it("says unconfirmed, not closed, when the browser never reports the end of the dialog", async () => {
    frames.onPrint = () => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); };
    const job = printDocument(simple(), { key: nextKey() });
    await vi.waitFor(() => expect(frames.printed).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(job).resolves.toBe("unconfirmed");
  });
});

describe("settings screen", () => {
  it("stores the layout of this device and prints a test that is not a valid receipt", async () => {
    render(<PrintSettings shop={{ ...shop, receiptFooter: "" }} />);
    const width = screen.getByLabelText("Largeur imprimable (mm)");
    fireEvent.change(width, { target: { value: "68" } });
    fireEvent.blur(width);
    expect(loadPrintPreferences().printableWidth).toBe(68);
    fireEvent.change(screen.getByLabelText("Largeur du papier"), { target: { value: "58" } });
    expect(loadPrintPreferences()).toMatchObject({ paperWidth: 58, printableWidth: 48 });
    fireEvent.click(screen.getByRole("button", { name: "Imprimer un test" }));
    await waitFor(() => expect(frames.printed).toEqual([["receipt"], ["stub"]]));
    expect(document.querySelector<HTMLIFrameElement>("iframe[data-print-frame]")!.contentDocument!.body.textContent).toContain("SANS VALEUR");
    cleanup();
  });
});
