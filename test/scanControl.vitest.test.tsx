import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../src/context/auth-context";
import { LIVE_POLL_MS } from "../src/lib/live";
import { setVerifiedUser } from "../src/lib/sessionManager";
import SalesHistory from "../src/pages/history/SalesHistory";
import SortieHistory from "../src/pages/SortieHistory";
import ScanControl from "../src/scanControl/ScanControl";
import type { Role } from "../src/types/auth";

const TOKEN = `EDM1:${"A".repeat(43)}`;
const row = (receiptNumber: string, extra = {}) => ({ id: receiptNumber, receiptNumber, customer: "Alice", amount: 30, pieces: 3, soldAt: "2026-12-23T08:00:00Z", paid: false, paidBy: null, paidAt: null, out: false, outBy: null, outAt: null, ...extra });
const board = (waiting: object[], done: object[]) => ({ waitingCount: waiting.length, waiting, doneCount: done.length, done });
const saleReceipt = (extra = {}) => ({ code: "APPROVED", message: "PAIEMENT APPROUVÉ", receiptNumber: "SALE-1", amount: 30, customer: "Alice", approvedBy: "Awa", approvedAt: "2026-12-23T09:00:00Z", ...extra });

let counters: { sales: number; entries: number; expenses: number };
let boardNow: object;
let saleNow: object;
let expenseNow: object;
let scan: () => Response | Promise<Response>;
let keys: (string | null)[];
let listReads: number;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.setItem("token", "t");
  counters = { sales: 1, entries: 1, expenses: 1 };
  boardNow = board([row("SALE-1")], []);
  keys = [];
  listReads = 0;
  scan = () => Response.json(saleReceipt());
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === "POST") { keys.push(new Headers(init.headers).get("X-Idempotency-Key")); return scan(); }
    if (url.endsWith("/live")) return Response.json(counters);
    if (url.includes("/receipt/board/")) return Response.json(boardNow);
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

test("a payment scan is confirmed in green and moves the receipt between the lists", async () => {
  show(<ScanControl mode="approve" />, "cashier_supervisor");
  const waiting = await screen.findByRole("region", { name: "À payer" });
  expect(await within(waiting).findByText("SALE-1")).toBeInTheDocument();
  boardNow = board([], [row("SALE-1", { paid: true, paidBy: "Awa", paidAt: "2026-12-23T09:00:00Z" })]);
  await usb(TOKEN);
  await screen.findByText("PAIEMENT APPROUVÉ");
  expect(resultBox()).toHaveClass("is-ok");
  const done = screen.getByRole("region", { name: "Payés aujourd'hui" });
  const line = (await within(done).findByText("SALE-1")).closest("li")!;
  expect(line).toHaveClass("is-latest");
  expect(line).toHaveTextContent("Pas encore sorti");
  expect(within(screen.getByRole("region", { name: "À payer" })).queryByText("SALE-1")).not.toBeInTheDocument();
});

test("a receipt already used is never green, and says what to do", async () => {
  scan = () => Response.json(saleReceipt({ code: "ALREADY_VERIFIED", message: "DÉJÀ CONTRÔLÉ À LA SORTIE", verifiedBy: "Luc", verifiedAt: "2026-12-23T10:00:00Z" }));
  const { unmount } = show(<ScanControl mode="verify" />, "inventory_manager");
  await usb(TOKEN);
  await screen.findByText("NE LAISSEZ PAS SORTIR À NOUVEAU");
  expect(resultBox()).toHaveClass("is-stop");
  expect(resultBox()).toHaveTextContent("Luc");
  unmount();
  scan = () => Response.json(saleReceipt({ code: "ALREADY_APPROVED", message: "DÉJÀ PAYÉ / DÉJÀ VALIDÉ" }));
  show(<ScanControl mode="approve" />, "cashier_supervisor");
  await usb(TOKEN);
  await screen.findByText("N'encaissez pas une deuxième fois.");
  expect(resultBox()).toHaveClass("is-warn");
});

test("the exit shows the goods to compare", async () => {
  scan = () => Response.json(saleReceipt({ message: "PAIEMENT APPROUVÉ — SORTIE AUTORISÉE", items: [{ name: "Sac noir", quantity: 2 }, { name: "Robe", quantity: 1 }] }));
  show(<ScanControl mode="verify" />, "inventory_manager");
  await usb(TOKEN);
  expect(await screen.findByText("SORTIE AUTORISÉE")).toBeInTheDocument();
  expect(resultBox()).toHaveTextContent("2 × Sac noir");
  expect(resultBox()).toHaveTextContent("1 × Robe");
});

test("after a lost answer the same receipt keeps its key; a used key is never reused", async () => {
  scan = () => Promise.reject(new TypeError("Failed to fetch"));
  show(<ScanControl mode="approve" />, "cashier_supervisor");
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

test("an expense receipt is explained and never sent; a stray key is ignored", async () => {
  show(<ScanControl mode="approve" />, "cashier_supervisor");
  await usb("DEP:0123456789ABCDEF");
  expect(await screen.findByText("REÇU DE DÉPENSE")).toBeInTheDocument();
  cleanup();
  show(<ScanControl mode="approve" />, "cashier_supervisor");
  await usb("E");
  expect(document.querySelector(".scan-result")).toBeNull();
  expect(keys).toHaveLength(0);
});

test("a payment confirmed at the cash desk appears at the exit by itself", async () => {
  boardNow = board([], []);
  show(<ScanControl mode="verify" />, "inventory_manager");
  await screen.findByText("Aucun reçu payé n'attend le contrôle.");
  await pass(200);
  boardNow = board([row("SALE-7", { paid: true, paidBy: "Awa", paidAt: "2026-12-23T09:00:00Z" })], []);
  await pass(LIVE_POLL_MS);
  expect(screen.queryByText("SALE-7")).not.toBeInTheDocument(); // nothing announced: nothing reloaded
  counters = { ...counters, sales: 2 };
  await pass(LIVE_POLL_MS + 200);
  expect(await screen.findByText("SALE-7")).toBeInTheDocument();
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
  show(<ScanControl mode="verify" />, "inventory_manager");
  await pass(300);
  const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/live")).length;
  const visibility = (value: string) => { Object.defineProperty(document, "visibilityState", { value, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
  await act(async () => visibility("hidden"));
  await pass(LIVE_POLL_MS);
  const before = asked();
  await pass(LIVE_POLL_MS * 5);
  expect(asked()).toBe(before);
  boardNow = board([row("SALE-8")], []);
  counters = { ...counters, sales: counters.sales + 11 };
  await act(async () => visibility("visible"));
  expect(await screen.findByText("SALE-8")).toBeInTheDocument();
});
