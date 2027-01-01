import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../src/context/auth-context";
import { LIVE_POLL_MS } from "../src/lib/live";
import { setVerifiedUser } from "../src/lib/sessionManager";
import SalesHistory from "../src/pages/history/SalesHistory";
import SortieHistory from "../src/pages/SortieHistory";
import ReceiptScannerPage from "../src/components/ReceiptScannerPage";
import type { Role } from "../src/types/auth";

const TOKEN = `EDM1:${"A".repeat(43)}`;
const saleReceipt = (extra = {}) => ({ code: "APPROVED", message: "PAIEMENT APPROUVÉ", receiptNumber: "SALE-1", amount: 30, customer: "Alice", approvedBy: "Awa", approvedAt: "2026-12-23T09:00:00Z", ...extra });

let counters: { sales: number; entries: number; expenses: number };
let saleNow: object;
let expenseNow: object;
let scan: () => Response | Promise<Response>;
let keys: (string | null)[];
let listReads: number;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.setItem("token", "t");
  counters = { sales: 1, entries: 1, expenses: 1 };
  keys = [];
  listReads = 0;
  scan = () => Response.json(saleReceipt());
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === "POST") { keys.push(new Headers(init.headers).get("X-Idempotency-Key")); return scan(); }
    if (url.endsWith("/live")) return Response.json(counters);
    if (url.includes("/scan-stats")) return Response.json({ total: 1, paymentApproved: 0, paymentPending: 1, exitControlled: 0, awaitingExitControl: 0 });
    const page = { success: true, timeframe: { description: "" }, filtersApplied: {}, pagination: { page: 1, limit: 50, totalRecords: 1, totalPages: 1 } };
    const none = { count: 0, amount: 0 };
    if (/\/sales(\?|$)/.test(url)) { listReads += 1; return Response.json({ ...page, data: [saleNow], summary: {} }); }
    if (/\/expenses(\?|$)/.test(url)) return Response.json({ ...page, data: [expenseNow], summary: { totalRecords: 1, totalAmount: 40, pending: none, validated: none, rejected: none } });
    return Response.json({});
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const show = (page: React.ReactNode, role: Role) => {
  const user = { id: "u1", username: "Awa", email: "a@x.t", role };
  setVerifiedUser(user);
  return render(<AuthContext.Provider value={{ user, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}><MemoryRouter>{page}</MemoryRouter></AuthContext.Provider>);
};
const usb = async (text: string) => { await act(async () => { for (const key of [...text, "Enter"]) fireEvent.keyDown(document.body, { key }); }); };
const pass = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const resultBox = () => document.querySelector(".scan-result")!;

test("Validation paiement confirms in green and lists nothing", async () => {
  show(<ReceiptScannerPage mode="approve" />, "cashier_supervisor");
  await usb(TOKEN);
  await screen.findByText("PAIEMENT APPROUVÉ");
  expect(resultBox()).toHaveClass("is-ok");
  await pass(LIVE_POLL_MS * 2);
  expect(document.querySelector(".scan-list")).toBeNull();
  expect(document.body).not.toHaveTextContent(/À payer|Payés aujourd'hui/);
  expect(vi.mocked(fetch).mock.calls.some(([url]) => /board|\/live/.test(String(url)))).toBe(false);
});

test("Contrôle sortie shows the scanner alone, before and after a scan", async () => {
  scan = () => Response.json(saleReceipt({ message: "PAIEMENT APPROUVÉ — SORTIE AUTORISÉE" }));
  for (const role of ["inventory_manager", "admin"] as const) {
    show(<ReceiptScannerPage mode="verify" />, role);
    await usb(TOKEN);
    await screen.findByText("SORTIE AUTORISÉE");
    await pass(LIVE_POLL_MS * 2);
    expect(document.body).not.toHaveTextContent(/Payés, à contrôler|Sortis aujourd'hui/);
    cleanup();
  }
  expect(vi.mocked(fetch).mock.calls.some(([url]) => /board|\/live/.test(String(url)))).toBe(false);
});

test("a transfer slip is checked at the exit, at its own address, and refused at the cash desk", async () => {
  const slip = { code: "APPROVED", message: "TRANSFERT CONFIRMÉ — SORTIE AUTORISÉE", receiptNumber: "TR-1", shopName: "Mitwaba", items: [{ name: "Sac", quantity: 4, unit: "pcs" }, { name: "Tissu", quantity: 2.5, unit: "kg" }] };
  scan = () => Response.json(slip);
  const { unmount } = show(<ReceiptScannerPage mode="verify" />, "inventory_manager");
  await usb("trf:0123456789abcdef");
  await screen.findByText("SORTIE AUTORISÉE");
  expect(resultBox()).toHaveClass("is-ok");
  for (const text of ["TR-1", "Mitwaba", "4 × Sac", "2.5 kg Tissu"]) expect(resultBox()).toHaveTextContent(text);
  const [url, init] = vi.mocked(fetch).mock.calls.find(([, options]) => options?.method === "POST")!;
  expect(String(url)).toMatch(/\/stock-transfers\/exit\/scan$/);
  expect(JSON.parse(String(init!.body))).toEqual({ token: "TRF:0123456789ABCDEF" });
  scan = () => Response.json({ ...slip, code: "ALREADY_VERIFIED", message: "DÉJÀ CONTRÔLÉ À LA SORTIE", verifiedBy: "Luc" }, { status: 409 });
  await pass(5000);
  await usb("TRF:0123456789ABCDEF");
  await screen.findByText("NE LAISSEZ PAS SORTIR À NOUVEAU");
  expect(resultBox()).toHaveClass("is-stop");
  unmount();
  const sent = vi.mocked(fetch).mock.calls.length;
  show(<ReceiptScannerPage mode="approve" />, "cashier_supervisor");
  await usb("TRF:0123456789ABCDEF");
  await screen.findByText("BON DE TRANSFERT");
  expect(resultBox()).toHaveClass("is-stop");
  expect(vi.mocked(fetch).mock.calls).toHaveLength(sent);
});

test("a receipt already used is never green, and says what to do", async () => {
  scan = () => Response.json(saleReceipt({ code: "ALREADY_VERIFIED", message: "DÉJÀ CONTRÔLÉ À LA SORTIE", verifiedBy: "Luc", verifiedAt: "2026-12-23T10:00:00Z" }));
  const { unmount } = show(<ReceiptScannerPage mode="verify" />, "inventory_manager");
  await usb(TOKEN);
  await screen.findByText("NE LAISSEZ PAS SORTIR À NOUVEAU");
  expect(resultBox()).toHaveClass("is-stop");
  expect(resultBox()).toHaveTextContent("Luc");
  unmount();
  scan = () => Response.json(saleReceipt({ code: "ALREADY_APPROVED", message: "DÉJÀ PAYÉ / DÉJÀ VALIDÉ" }));
  show(<ReceiptScannerPage mode="approve" />, "cashier_supervisor");
  await usb(TOKEN);
  await screen.findByText("N'encaissez pas une deuxième fois.");
  expect(resultBox()).toHaveClass("is-warn");
});

test("the exit shows the goods to compare", async () => {
  scan = () => Response.json(saleReceipt({ message: "PAIEMENT APPROUVÉ — SORTIE AUTORISÉE", items: [{ name: "Sac noir", quantity: 2 }, { name: "Robe", quantity: 1 }] }));
  show(<ReceiptScannerPage mode="verify" />, "inventory_manager");
  await usb(TOKEN);
  expect(await screen.findByText("SORTIE AUTORISÉE")).toBeInTheDocument();
  expect(resultBox()).toHaveTextContent("2 × Sac noir");
  expect(resultBox()).toHaveTextContent("1 × Robe");
});

test("after a lost answer the same receipt keeps its key; a used key is never reused", async () => {
  scan = () => Promise.reject(new TypeError("Failed to fetch"));
  show(<ReceiptScannerPage mode="approve" />, "cashier_supervisor");
  await usb(TOKEN);
  await screen.findByText("ERREUR DE CONNEXION");
  scan = () => Response.json({ code: "ERROR", message: "x" }, { status: 500 });
  await usb(TOKEN);
  await waitFor(() => expect(keys).toHaveLength(2));
  await waitFor(() => expect(resultBox()).toHaveTextContent("x"));
  scan = () => Response.json(saleReceipt());
  await usb(TOKEN);
  await screen.findByText("PAIEMENT APPROUVÉ");
  expect(keys[0]).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  expect(new Set(keys).size).toBe(1);
  await pass(3000);
  await usb(TOKEN);
  await waitFor(() => expect(keys).toHaveLength(4));
  expect(keys[3]).not.toBe(keys[0]);
});

test("at the exit an expense receipt is explained and never sent; a stray key is ignored", async () => {
  show(<ReceiptScannerPage mode="verify" />, "inventory_manager");
  await usb("DEP:0123456789ABCDEF");
  expect(await screen.findByText("REÇU DE LA CAISSE")).toBeInTheDocument();
  cleanup();
  show(<ReceiptScannerPage mode="approve" />, "cashier_supervisor");
  await usb("E");
  expect(document.querySelector(".scan-result")).toBeNull();
  expect(keys).toHaveLength(0);
});

test("the sales history follows a scan made elsewhere, open details included", async () => {
  const sale = (receiptVerification: object) => ({ _id: "s1", saleId: "SALE-1", type: "sale", status: "completed", customer: { name: "Alice", phone: "", email: "" }, items: [{ productId: "p", name: "Savon", quantity: 1, price: 5, total: 5 }], subtotal: 5, total: 5, paymentMethod: "cash", createdAt: "2026-12-23T08:00:00Z", updatedAt: "2026-12-23T08:00:00Z", receiptVerification });
  saleNow = sale({ version: 1, paymentStatus: "pending", exitVerification: { verified: false } });
  show(<SalesHistory />, "admin");
  await screen.findByText("SALE-1");
  await pass(200);
  const reads = listReads;
  saleNow = sale({ version: 1, paymentStatus: "approved", approvedBy: { username: "Awa" }, approvedAt: "2026-12-23T09:00:00Z", exitVerification: { verified: true, verifiedBy: { username: "Luc" }, verifiedAt: "2026-12-23T10:00:00Z" } });
  counters = { ...counters, sales: counters.sales + 5 };
  await pass(LIVE_POLL_MS + 200);
  const line = (await screen.findByText("SALE-1")).closest("tr")!;
  await waitFor(() => expect(line.isConnected ? line : screen.getByText("SALE-1").closest("tr")).toHaveTextContent("Awa"));
  expect(screen.getByText("SALE-1").closest("tr")).toHaveTextContent("Luc");
  expect(listReads).toBe(reads + 1);
  counters = { ...counters, expenses: 99 };
  await pass(LIVE_POLL_MS + 200);
  expect(listReads).toBe(reads + 1); // another area changed
});

test("the administrator sees an expense paid as soon as it is scanned", async () => {
  const base = { _id: "e1", expenseId: "EXP-1", reason: "Transport", recipientName: "K", recipientPhone: "0", amount: 40, enteredAmount: 40, enteredCurrency: "USD", paymentMethod: "cash", status: "validated", recordedBy: "Awa", createdAt: "2026-12-23T10:00:00Z" };
  expenseNow = { ...base, payout: { status: "printed", issue: 1 } };
  show(<SortieHistory />, "admin");
  await screen.findByText("Argent à remettre");
  await pass(200);
  expenseNow = { ...base, payout: { status: "paid", issue: 1, paidByName: "Awa", paidAt: "2026-12-23T11:00:00Z" } };
  counters = { ...counters, expenses: counters.expenses + 7 };
  await pass(LIVE_POLL_MS + 200);
  expect(await screen.findByText("Argent remis")).toBeInTheDocument();
});

test("a hidden page asks nothing, and catches up when it is shown again", async () => {
  expenseNow = { _id: "e1", expenseId: "EXP-1", reason: "Transport", recipientName: "K", recipientPhone: "0", amount: 40, enteredAmount: 40, enteredCurrency: "USD", paymentMethod: "cash", status: "validated", recordedBy: "Awa", createdAt: "2026-12-23T10:00:00Z", payout: { status: "printed", issue: 1 } };
  show(<SortieHistory />, "admin");
  await screen.findByText("Argent à remettre");
  await pass(300);
  const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/live")).length;
  const visibility = (value: string) => { Object.defineProperty(document, "visibilityState", { value, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
  await act(async () => visibility("hidden"));
  await pass(LIVE_POLL_MS);
  const before = asked();
  await pass(LIVE_POLL_MS * 5);
  expect(asked()).toBe(before);
  expenseNow = { ...expenseNow, payout: { status: "paid", issue: 1, paidByName: "Awa", paidAt: "2026-12-23T11:00:00Z" } };
  counters = { ...counters, expenses: counters.expenses + 11 };
  await act(async () => visibility("visible"));
  expect(await screen.findByText("Argent remis")).toBeInTheDocument();
});
