// Nothing is shown, printed or counted before the server has confirmed it, and
// what is shown then is what the server recorded.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../src/i18n";
import NewSale from "../src/pages/NewSale";
import Remboursements from "../src/pages/Remboursements";
import { AuthContext } from "../src/context/auth-context";
import { setVerifiedUser } from "../src/lib/sessionManager";
import { getNotificationState, markAllRead, markRead, refreshRecent, removeNotification, startNotifications, stopNotifications } from "../src/notifications/store";
import { formatReceiptDateGMT2 } from "../src/utils/dateUtils";
import { allowImages, controlPrintFrames } from "./helpers/printFrames";

const user = { id: "u1", username: "Cashier", email: "c@example.com", role: "admin" as const };
type Call = { method: string; path: string; body: Record<string, unknown>; key: string | null };
let calls: Call[];
let answer: (call: Call) => Response | Promise<Response> | undefined;
let rate: number;
let frames: ReturnType<typeof controlPrintFrames>;
const sent = (path: string, method = "POST") => calls.filter((call) => call.path === path && call.method === method);

beforeEach(() => {
  localStorage.setItem("token", "t");
  setVerifiedUser(user);
  Element.prototype.scrollIntoView = () => undefined;
  frames = controlPrintFrames();
  allowImages();
  calls = [];
  rate = 2850;
  answer = () => undefined;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const call = { method: init.method || "GET", path: url.replace("https://api.test.invalid/api", "").split("?")[0], body: init.body ? JSON.parse(String(init.body)) : {}, key: new Headers(init.headers).get("X-Idempotency-Key") };
    calls.push(call);
    const given = await answer(call);
    if (given) return given;
    if (call.path === "/products") return Response.json([{ _id: "p1", name: "Savon", stock: 10, price: 5, status: "active" }]);
    if (call.path.startsWith("/exchange-rates")) return Response.json({ rate });
    return Response.json({});
  }));
});
afterEach(() => {
  cleanup(); stopNotifications(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  document.querySelectorAll("iframe").forEach((frame) => frame.remove());
});
const show = (page: React.ReactNode) => render(<AuthContext.Provider value={{ user, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}><MemoryRouter>{page}</MemoryRouter></AuthContext.Provider>);

async function cartInFrancs() {
  const { container } = show(<NewSale />);
  const search = await waitFor(() => screen.getByRole("combobox", { name: /article/i }));
  await waitFor(() => { fireEvent.focus(search); fireEvent.change(search, { target: { value: "Savon" } }); expect(screen.getAllByRole("option").length).toBeGreaterThan(0); });
  fireEvent.keyDown(search, { key: "ArrowDown" });
  fireEvent.keyDown(search, { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "FC" }));
  fireEvent.change(container.querySelector('[name="priceInFC"]')!, { target: { value: "28500" } });
  fireEvent.change(container.querySelector('[name="quantity"]')!, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Ajouter au panier" }));
  fireEvent.change(container.querySelector('[name="customerName"]')!, { target: { value: "Alice" } });
  return () => fireEvent.click(screen.getAllByRole("button", { name: i18n.t("newSale.submit") })[0]);
}

test("another rate in force: the sale is refused, the cart follows the rate, and the next attempt is accepted", async () => {
  const submit = await cartInFrancs();
  rate = 3000; // changed by the administrator meanwhile
  answer = ({ method, path, body }) => (method === "POST" && path === "/sales" && body.exchangeRate !== rate
    ? Response.json({ code: "RATE_CHANGED", error: "Le taux de change a été modifié. Vérifiez les montants puis validez à nouveau." }, { status: 409 }) : undefined);
  submit();
  expect(await screen.findByText(/Le taux de change a été modifié/)).toBeInTheDocument();
  expect(frames.printed).toEqual([]);
  submit();
  await waitFor(() => expect(sent("/sales")).toHaveLength(2));
  const [first, second] = sent("/sales").map(({ body }) => (body.items as Array<{ enteredPrice: number; price: number; exchangeRate: number }>)[0]);
  expect([first.enteredPrice, first.price, first.exchangeRate]).toEqual([28500, 10, 2850]);
  expect([second.enteredPrice, second.price, second.exchangeRate]).toEqual([28500, 9.5, 3000]);
});

test("the receipt shows the articles, the seller and the moment recorded by the server", async () => {
  const submit = await cartInFrancs();
  const createdAt = "2026-12-24T10:20:00.000Z";
  answer = ({ method, path }) => (method === "POST" && path === "/sales" ? Response.json({
    _id: "id1", saleId: "S1", receiptToken: `EDM1:${"A".repeat(43)}`, createdAt, salesPerson: "Nom Serveur", subtotal: 20, total: 20,
    items: [{ name: "Savon du serveur", quantity: 2, price: 10, enteredPrice: 28500, enteredCurrency: "FC", priceUSD: 10, priceFC: 28500, exchangeRate: 2850, total: 20 }],
  }, { status: 201 }) : undefined);
  let printed = "";
  frames.onPrint = (win) => { printed += win.document.body.innerHTML; win.dispatchEvent(new Event("afterprint")); };
  submit();
  await waitFor(() => expect(printed).toContain("Savon du serveur"));
  expect(printed).toContain("NOM SERVEUR");
  expect(printed).toContain(formatReceiptDateGMT2(createdAt));
});

test("a debt sent again after a lost answer carries the same key", async () => {
  let lost = true;
  answer = ({ method, path }) => {
    if (path.startsWith("/creditors/overview")) return Response.json({ creditors: [], movements: [], summary: { borrowed: 0, repaid: 0, outstanding: 0 } });
    if (path !== "/creditors") return undefined;
    if (method === "GET") return Response.json([]);
    if (lost) { lost = false; return Promise.reject(new TypeError("Failed to fetch")); }
    return Response.json({ _id: "c1" }, { status: 201 });
  };
  const failures = vi.fn();
  process.on("unhandledRejection", failures);
  const { container } = show(<Remboursements />);
  await waitFor(() => expect(container.querySelector("form")).toBeTruthy());
  const form = container.querySelector("form")!;
  await userEvent.type(form.querySelector("input")!, "Banque");
  await act(async () => { fireEvent.submit(form); await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(screen.getByRole("status")).toHaveTextContent("rien n'est confirmé");
  await act(async () => { fireEvent.submit(form); });
  await waitFor(() => expect(sent("/creditors")).toHaveLength(2));
  const [first, second] = sent("/creditors");
  expect(first.key).toMatch(/^[\w-]{16,}$/);
  expect(second.key).toBe(first.key);
  process.off("unhandledRejection", failures);
  expect(failures).not.toHaveBeenCalled();
});

test("notifications change on the screen only once the server has confirmed", async () => {
  const item = (id: string) => ({ id, type: "expense.recorded", category: "expenses", priority: "normal", params: {}, read: false, createdAt: new Date().toISOString() });
  let release: ((response: Response) => void) | null = null;
  answer = ({ method, path }) => {
    if (path === "/notifications/unread-count") return Response.json({ rev: 1, unread: 2 });
    if (path === "/notifications/" && method === "GET") return Response.json({ items: [item("a"), item("b")], rev: 1, unread: 2, nextCursor: null, hasMore: false });
    if (method === "PATCH" || method === "DELETE") return new Promise((resolve) => { release = resolve; });
    return undefined;
  };
  startNotifications("u1");
  await refreshRecent();
  await waitFor(() => expect(getNotificationState().sync?.unread).toBe(2));
  const view = () => { const { recent, sync } = getNotificationState(); return [recent.map(({ id, read }) => `${id}${read ? "+" : "-"}`).join(" "), sync?.unread]; };
  const step = async (action: () => Promise<unknown>, response: Response) => {
    const before = view();
    release = null;
    const running = action().catch(() => "refused");
    await waitFor(() => expect(release).toBeTruthy());
    expect(view()).toEqual(before);
    release!(response);
    await running;
    return view();
  };
  expect(await step(() => markRead("a"), Response.json({ rev: 2, unread: 1 }))).toEqual(["a+ b-", 1]);
  expect(await step(() => removeNotification("b"), Response.json({}, { status: 500 }))).toEqual(["a+ b-", 1]);
  expect(await step(markAllRead, Response.json({ rev: 3, unread: 0 }))).toEqual(["a+ b+", 0]);
  expect(await step(() => removeNotification("b"), Response.json({ rev: 4, unread: 0 }))).toEqual(["a+", 0]);
});
