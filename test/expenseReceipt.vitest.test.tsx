import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../src/context/auth-context";
import ReceiptScannerPage from "../src/components/ReceiptScannerPage";
import SortieHistory from "../src/pages/SortieHistory";
import i18n from "../src/i18n";
import { buildExpenseDocument } from "../src/printing/cashDocuments";
import { createExpenseQr, createReceiptQr } from "../src/printing/receiptQr";
import { printDocument, type PrintOptions } from "../src/printing/printService";
import type { PrintDocument } from "../src/printing/printDocument";
import type { Role } from "../src/types/auth";

vi.mock("../src/printing/printService", () => ({ printDocument: vi.fn() }));
const printed = vi.mocked(printDocument);
const CODE = "DEP:0123456789ABCDEF";
const none = { count: 0, amount: 0 };
const base = { _id: "e1", expenseId: "EXP-1", reason: "Transport", recipientName: "Kasongo", recipientPhone: "099", amount: 40, enteredAmount: 40, enteredCurrency: "USD", paymentMethod: "cash", status: "validated", recordedBy: "Awa", createdAt: "2026-12-22T10:00:00Z", updatedAt: "2026-12-22T10:00:00Z", validatedBy: "patron" };
type Answer = () => Response | Promise<Response>;
let expense: Record<string, unknown>;
let print: Answer, scan: Answer, reopen: Answer, receive: Answer;
let calls: { path: string; body: unknown; key: string | null }[];

beforeEach(() => {
  localStorage.setItem("token", "t");
  calls = [];
  expense = { ...base, payout: { status: "to_print", issue: 0 } };
  print = () => { expense = { ...expense, payout: { status: "printed", issue: 1, printedAt: "2026-12-22T11:00:00Z", printedByName: "Awa" } }; return Response.json({ expense, receiptToken: CODE }); };
  scan = () => Response.json({ expense: base, paidAt: "2026-12-22T12:00:00Z", paidByName: "Awa" });
  reopen = () => { expense = { ...expense, payout: { status: "to_print", issue: 1 } }; return Response.json({ expense }); };
  printed.mockReset().mockImplementation(async (_document: PrintDocument, options: PrintOptions) => { options.onPhase?.("dialog", ["receipt"]); return "closed"; });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const open = async (role: Role, page: "history" | "scan" = "history") => {
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
    const path = new URL(input).pathname.replace("/api", "");
    if (init.method === "POST") {
      calls.push({ path, body: JSON.parse(String(init.body)), key: new Headers(init.headers).get("X-Idempotency-Key") });
      return path === "/entries/reception/scan" ? receive() : path.endsWith("/scan") ? scan() : path.endsWith("/reopen") ? reopen() : print();
    }
    if (path.endsWith("/permissions/me")) return Response.json({ isAdmin: role === "admin", canValidate: role === "admin", canEditAll: role === "admin", canDeleteAll: role === "admin", userId: "u1", userName: "Awa" });
    return Response.json({ success: true, data: path === "/expenses" ? [expense] : [], timeframe: { description: "" }, summary: { totalRecords: 1, totalAmount: 40, pending: none, validated: none, rejected: none }, filtersApplied: {}, pagination: { page: 1, limit: 50, totalRecords: 1, totalPages: 1 } });
  }));
  const user = { id: "u1", username: "Awa", email: "a@x.t", role };
  render(<AuthContext.Provider value={{ user, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}><MemoryRouter>{page === "scan" ? <ReceiptScannerPage mode="approve" /> : <SortieHistory />}</MemoryRouter></AuthContext.Provider>);
  if (page === "history") await screen.findByText("EXP-1");
  return userEvent.setup();
};
/** What a USB scanner does. */
const usb = async (text: string, target: Element | Window = window) => { await act(async () => { for (const key of [...text, "Enter"]) fireEvent.keyDown(target, { key }); }); };
const scans = () => calls.filter((call) => call.path === "/expenses/payout/scan");

test("printing is announced as unique, asked once, and carries the server's code", async () => {
  const actor = await open("cashier_supervisor");
  await actor.click(screen.getByRole("button", { name: "Imprimer le reçu" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Une seule impression est permise");
  expect(calls).toHaveLength(0);
  await actor.dblClick(within(dialog).getByRole("button", { name: "Imprimer" }));
  await waitFor(() => expect(printed).toHaveBeenCalledTimes(1));
  expect(calls).toHaveLength(1);
  expect(calls[0].key).toMatch(/^[\w-]{16,}$/);
  expect(printed.mock.calls[0][0].sections[0]).toMatchObject({ requiresQr: true });
  expect(printed.mock.calls[0][0].sections[0].html).toContain("Valable une seule fois");
  const [theirs, cashier] = printed.mock.calls[0][0].sections;
  expect(printed.mock.calls[0][0].sections).toHaveLength(2); // theirs, then the caisse's
  expect(cashier).toMatchObject({ id: "stub", requiresQr: true });
  expect(cashier.html).toContain("cashier-band");
  expect(theirs.html).not.toContain("cashier-band");
  const code = (html: string) => /<img[^>]+src="([^"]+)"/.exec(html.slice(html.indexOf("receipt-qr")))![1];
  expect(code(cashier.html)).toBe(code(theirs.html));
  expect(await screen.findByText("Argent à remettre")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Imprimer le reçu" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Donner une autre chance" })).not.toBeInTheDocument();
});

test("a lost answer or a window that never opened is finished with the same key", async () => {
  const first = print;
  print = () => { throw new TypeError("Failed to fetch"); };
  const actor = await open("cashier_supervisor");
  const click = async () => { await actor.click(screen.getByRole("button", { name: "Imprimer le reçu" })); await actor.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Imprimer" })); };
  await click();
  await screen.findByRole("alert");
  print = first;
  printed.mockRejectedValueOnce(new Error("fenêtre bloquée"));
  await click();
  await actor.click(await screen.findByRole("button", { name: "Terminer l'impression" }));
  await waitFor(() => expect(calls).toHaveLength(3));
  expect(new Set(calls.map((call) => call.key)).size).toBe(1);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Terminer l'impression" })).not.toBeInTheDocument());
});

test("an expense validated before keeps its receipt: no QR, no question, no server call", async () => {
  expense = { ...base };
  const actor = await open("cashier_supervisor");
  for (let time = 1; time <= 2; time += 1) {
    await actor.click(screen.getByRole("button", { name: "Imprimer le reçu" }));
    await waitFor(() => expect(printed).toHaveBeenCalledTimes(time));
  }
  expect(printed.mock.calls[0][0].sections).toHaveLength(1);
  expect(printed.mock.calls[0][0].sections[0].html).not.toContain("receipt-qr");
  expect(calls).toHaveLength(0);
});

test("one scan confirms that the money is given and shows whom and how much", async () => {
  await open("cashier_supervisor", "scan");
  expect(screen.getByRole("region", { name: "Paiement d'une vente" })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Reçus de vente" })).toBeChecked();
  expect(screen.queryByRole("region", { name: "Argent d'une dépense ou d'une entrée" })).not.toBeInTheDocument();
  await usb(CODE); // recognised: its own scan is shown
  expect(screen.getByRole("radio", { name: "Dépenses et entrées" })).toBeChecked();
  expect(screen.queryByRole("region", { name: "Paiement d'une vente" })).not.toBeInTheDocument();
  const answer = await screen.findByText("Argent remis, c'est confirmé");
  expect(answer.closest("[role=status]")).toHaveTextContent(/\$40\.00.*Kasongo/);
  await usb(CODE); // the trigger held too long
  expect(scans().map((call) => call.body)).toEqual([{ token: CODE }]);
});

test("Caps Lock and refusals; a sale receipt goes to the sale, and one answer shows at a time", async () => {
  scan = () => Response.json({ code: "ALREADY_PAID", error: "Reçu déjà utilisé : l'argent a déjà été remis", expense: base, paidAt: "2026-12-22T12:00:00Z", paidByName: "Ben" }, { status: 409 });
  await open("cashier_supervisor", "scan");
  await usb("de");
  expect(scans()).toHaveLength(0);
  await usb(CODE.toLowerCase());
  const alert = (await screen.findByText(/Reçu déjà utilisé/)).closest("[role=alert]");
  expect(alert).toHaveTextContent(/Kasongo.*Remis par Ben/);
  await usb(`EDM1:${"a".repeat(43)}`);
  await waitFor(() => expect(calls.at(-1)!.path).toBe("/sales/receipt/approve"));
  expect(scans().map((call) => call.body)).toEqual([{ token: CODE }]);
  await waitFor(() => expect(document.querySelector(".scan-result")).toBeInTheDocument());
  expect(screen.queryByText(/Reçu déjà utilisé/)).not.toBeInTheDocument();
  scan = () => Response.json({ expense: base, paidAt: "2026-12-22T12:00:00Z", paidByName: "Awa" });
  await usb("DEP:FEDCBA9876543210");
  await screen.findByText("Argent remis, c'est confirmé");
  expect(document.querySelector(".scan-result")).toBeNull();
});

test("the supervisor chooses the scan; an answer that comes late is still shown", async () => {
  let answer!: (response: Response) => void;
  scan = () => new Promise<Response>((resolve) => { answer = resolve; });
  const actor = await open("cashier_supervisor", "scan");
  const sales = screen.getByRole("radio", { name: "Reçus de vente" });
  await actor.click(screen.getByRole("radio", { name: "Dépenses et entrées" }));
  expect(screen.getByText("Prêt à scanner")).toBeVisible();
  expect(calls).toHaveLength(0);
  await usb(CODE);
  await waitFor(() => expect(scans()).toHaveLength(1));
  expect(sales).toBeDisabled(); // not while the money is being confirmed
  await act(async () => answer(Response.json({ expense: base, paidAt: "2026-12-22T12:00:00Z", paidByName: "Awa" })));
  expect(await screen.findByText("Argent remis, c'est confirmé")).toBeVisible();
  await waitFor(() => expect(sales).toBeEnabled());
  await actor.click(sales);
  expect(screen.getByRole("region", { name: "Paiement d'une vente" })).toBeVisible();
  expect(screen.queryByText("Argent remis, c'est confirmé")).not.toBeInTheDocument();
});

test("without an answer the same paper can be scanned again at once", async () => {
  const works = scan;
  scan = () => { throw new TypeError("Failed to fetch"); };
  await open("cashier_supervisor", "scan");
  await usb(CODE);
  expect(await screen.findByText(/Scannez à nouveau avant de toucher/)).toBeInTheDocument();
  scan = works;
  await usb(CODE);
  expect(await screen.findByText("Argent remis, c'est confirmé")).toBeInTheDocument();
  expect(new Set(scans().map((call) => call.key)).size).toBe(1);
});

test("the administrator validates sales there, without seeing or using the expense scan", async () => {
  await open("admin", "scan");
  await usb(CODE);
  expect(await screen.findByText("REÇU DE LA CAISSE")).toBeInTheDocument();
  expect(screen.queryByText("Argent d'une dépense ou d'une entrée")).not.toBeInTheDocument();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(calls).toHaveLength(0);
});

test.each(["admin", "cashier_supervisor", "manager", "inventory_manager"] as Role[])("%s has no scan area in the expense history", async (role) => {
  await open(role);
  await usb(CODE);
  expect(screen.queryByText("Argent d'une dépense ou d'une entrée")).not.toBeInTheDocument();
  expect(screen.queryByText("Prêt à scanner")).not.toBeInTheDocument();
  expect(calls).toHaveLength(0);
});

test("an administrator gives another chance, with a reason and a warning when already paid", async () => {
  expense = { ...base, payout: { status: "paid", issue: 1, printedAt: "2026-12-22T11:00:00Z", printedByName: "Awa", paidAt: "2026-12-22T12:00:00Z", paidByName: "Awa" } };
  const actor = await open("admin");
  expect(screen.getByText("Argent remis")).toBeInTheDocument();
  await actor.click(screen.getByRole("button", { name: "Donner une autre chance" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("L'argent a déjà été remis par Awa");
  const allow = within(dialog).getByRole("button", { name: "Autoriser" });
  expect(allow).toBeDisabled();
  await actor.type(within(dialog).getByLabelText(/Motif/), "Scanné par erreur");
  await actor.click(allow);
  expect(await screen.findByRole("button", { name: "Imprimer le reçu" })).toBeInTheDocument();
  expect(calls).toEqual([{ path: "/expenses/e1/receipt/reopen", body: { reason: "Scanné par erreur" }, key: null }]);
});

test("the expense QR has the format of a sale's and is never interchangeable with one", async () => {
  const qr = await createExpenseQr(CODE);
  expect(qr.modules).toBe(33 + 8);
  await expect(createExpenseQr(`EDM1:${"a".repeat(43)}`)).rejects.toThrow();
  await expect(createReceiptQr(CODE)).rejects.toThrow();
  const data = { shop: { shopName: "S", shopAddress: "A", shopNumber: "1" }, date: "d", receiptNumber: "E", reason: "R", recipientName: "P", recipientPhone: "1", paymentMethod: "cash", amount: "$1", validatedBy: "A", validatedAt: "d" };
  expect(buildExpenseDocument(i18n.t, data, qr).sections[0].html).toMatch(/width:30\.780mm/);
});

test("the same scan confirms the money of an entry, once, and says so", async () => {
  const entry = { _id: "n1", entryId: "ENTRY-9", source: "Espèces", category: "Investissement", receivedFrom: { name: "Alice", phone: "+243" }, amount: 75, enteredAmount: 75, enteredCurrency: "USD", createdAt: "2026-12-22T10:00:00Z" };
  receive = () => Response.json({ entry, receivedAt: "2026-12-22T12:00:00Z", receivedByName: "Awa" });
  await open("cashier_supervisor", "scan");
  await usb("ENT:0123456789ABCDEF");
  const box = (await screen.findByText("Argent reçu, c'est confirmé")).closest("[role=status]");
  expect(box).toHaveTextContent(/\$75\.00.*Alice/);
  expect(box).toHaveTextContent(/Reçu par Awa/);
  expect(calls).toMatchObject([{ path: "/entries/reception/scan", body: { token: "ENT:0123456789ABCDEF" } }]);
  receive = () => Response.json({ code: "ALREADY_RECEIVED", error: "Reçu déjà utilisé : l'argent a déjà été reçu", entry, receivedAt: "2026-12-22T12:00:00Z", receivedByName: "Ben" }, { status: 409 });
  await usb("ENT:FEDCBA9876543210");
  expect((await screen.findByText(/l'argent a déjà été reçu/)).closest("[role=alert]")).toHaveTextContent(/Reçu par Ben/);
});
