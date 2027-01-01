import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import i18n from "../src/i18n";
import { MemoryRouter } from "react-router-dom";
import NewSale from "../src/pages/NewSale";
import SalesHistory from "../src/pages/history/SalesHistory";
import { AuthContext } from "../src/context/auth-context";
import { setVerifiedUser } from "../src/lib/sessionManager";
import { PRINT_PREFERENCES_KEY } from "../src/printing/printPreferences";
import { allowImages, controlPrintFrames } from "./helpers/printFrames";

const TOKEN = `EDM1:${"A".repeat(43)}`;
const user = { id: "u1", username: "Cashier", email: "c@example.com", role: "admin" as const };
const product = { _id: "p1", name: "Savon", stock: 10, price: 5, status: "active" };
let frames: ReturnType<typeof controlPrintFrames>;
let calls: Array<{ method: string; path: string }>;
let saleResponse: () => Response | Promise<Response>;
let tokenResponse: () => Response | Promise<Response>;

const posted = () => calls.filter((call) => call.method === "POST" && call.path === "/sales");
const tokenReads = () => calls.filter((call) => call.path.endsWith("/receipt-token"));

beforeEach(() => {
  localStorage.setItem("token", "t");
  setVerifiedUser(user);
  Element.prototype.scrollIntoView = () => undefined;
  frames = controlPrintFrames();
  allowImages();
  calls = [];
  let sold = 0;
  saleResponse = () => Response.json({ _id: `id${++sold}`, saleId: `SALE-${sold}`, receiptToken: TOKEN }, { status: 201 });
  tokenResponse = () => Response.json({ receiptToken: TOKEN });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test.invalid/api", "");
    calls.push({ method: init?.method || "GET", path });
    if (path.endsWith("/receipt-token")) return tokenResponse();
    if (path === "/sales") return init?.method === "POST" ? saleResponse() : Response.json({});
    if (path.startsWith("/products")) return Response.json({ products: [product] });
    if (path.startsWith("/exchange-rates")) return Response.json({ rate: 2850 });
    if (path.startsWith("/sales/scan-stats")) return Response.json({});
    if (path.startsWith("/sales")) return Response.json({ success: true, data: [recorded], pagination: { page: 1, limit: 20, totalRecords: 1, totalPages: 1 }, summary: {}, filtersApplied: {} });
    return Response.json({});
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.querySelectorAll("iframe").forEach((frame) => frame.remove());
});

const recorded = {
  _id: "64b000000000000000000001", saleId: "SALE-OLD", type: "sale", status: "completed",
  customer: { name: "Alice", phone: "", email: "" }, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z",
  items: [{ productId: "p1", name: "Savon", quantity: 1, price: 5, total: 5 }], subtotal: 5, total: 5, paymentMethod: "cash",
};

const withAuth = (page: React.ReactNode) => render(
  <AuthContext.Provider value={{ user, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}>{page}</AuthContext.Provider>,
);

async function fillCart(container: HTMLElement) {
  const search = await waitFor(() => screen.getByRole("combobox", { name: /article/i }));
  await waitFor(() => { fireEvent.focus(search); fireEvent.change(search, { target: { value: "Savon" } }); expect(screen.getAllByRole("option").length).toBeGreaterThan(0); });
  fireEvent.keyDown(search, { key: "ArrowDown" });
  fireEvent.keyDown(search, { key: "Enter" });
  fireEvent.change(container.querySelector('[name="quantity"]')!, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Ajouter au panier" }));
  fireEvent.change(container.querySelector('[name="customerName"]')!, { target: { value: "Alice" } });
}

const submitButton = () => screen.getAllByRole("button", { name: i18n.t("newSale.submit") })[0];

async function sell() {
  const { container } = withAuth(<MemoryRouter><NewSale /></MemoryRouter>);
  await fillCart(container);
  fireEvent.click(submitButton());
  await waitFor(() => expect(posted()).toHaveLength(1));
  return container;
}

test("a sale opens the receipt dialog then the stub dialog, and never asks the server to print", async () => {
  await sell();
  await waitFor(() => expect(frames.printed).toEqual([["receipt"], ["stub"]]));
  expect(await screen.findByText(/Fenêtre d'impression fermée/)).toBeInTheDocument();
  expect(calls.filter((call) => call.path.startsWith("/print"))).toEqual([]);
  expect(tokenReads()).toEqual([]);
});

test("submitting twice records one sale", async () => {
  let answer!: () => void;
  saleResponse = () => new Promise((resolve) => { answer = () => resolve(Response.json({ _id: "id1", saleId: "S", receiptToken: TOKEN }, { status: 201 })); });
  const { container } = withAuth(<MemoryRouter><NewSale /></MemoryRouter>);
  await fillCart(container);
  const button = submitButton();
  act(() => { button.click(); button.click(); }); // both before React can disable it
  await act(async () => answer());
  await waitFor(() => expect(frames.printed).toHaveLength(2));
  expect(posted()).toHaveLength(1);
});

test.each([
  ["the server returns no token", () => { saleResponse = () => Response.json({ _id: "id1", saleId: "S" }, { status: 201 }); }],
  ["the QR image is broken", () => allowImages({ size: 0 })],
])("when %s, the sale stays recorded, the cart is emptied and nothing is printed", async (_name, arrange) => {
  arrange();
  const container = await sell();
  expect(await screen.findByRole("alert")).toHaveTextContent(/QR de contrôle/);
  expect(screen.getByText(i18n.t("newSale.success"))).toBeInTheDocument();
  expect(container.querySelector('[name="customerName"]')).toHaveValue("");
  expect(frames.printed).toEqual([]);
  expect(posted()).toHaveLength(1);
});

test("after a failed preparation the receipt prints from memory, even without a connection", async () => {
  allowImages({ size: 0 });
  await sell();
  await screen.findByRole("alert");
  allowImages();
  tokenResponse = () => Promise.reject(new TypeError("Failed to fetch"));
  fireEvent.click(screen.getByRole("button", { name: "Reçu et souche" }));
  await waitFor(() => expect(frames.printed).toEqual([["receipt"], ["stub"]]));
  expect(tokenReads()).toEqual([]);
  expect(posted()).toHaveLength(1);
});

test("an extra copy needs the server's authorization; a document not printed yet does not", async () => {
  localStorage.setItem(PRINT_PREFERENCES_KEY, JSON.stringify({ saleDocuments: "receipt" }));
  await sell();
  await waitFor(() => expect(screen.getByRole("button", { name: "Souche seule" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Souche seule" }));
  await waitFor(() => expect(frames.printed).toEqual([["receipt"], ["stub"]]));
  expect(tokenReads()).toEqual([]);

  tokenResponse = () => Response.json({ message: "Access denied" }, { status: 403 });
  await waitFor(() => expect(screen.getByRole("button", { name: "Reçu client seul" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Reçu client seul" }));
  await screen.findByRole("alert");
  expect(tokenReads()).toEqual([{ method: "GET", path: "/sales/id1/receipt-token" }]);
  expect(frames.printed).toHaveLength(2);

  // Edited since: the token changed, so the copy in memory is out of date.
  tokenResponse = () => Response.json({ receiptToken: `EDM1:${"B".repeat(43)}` });
  fireEvent.click(screen.getByRole("button", { name: "Reçu client seul" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/modifiée/));
  expect(frames.printed).toHaveLength(2);
});

test("a historical reprint is authorized by the server first, and prints nothing when refused", async () => {
  withAuth(<SalesHistory />);
  const button = (await screen.findAllByRole("button", { name: "Imprimer le reçu" }))[0];
  fireEvent.click(button);
  await waitFor(() => expect(frames.printed).toEqual([["receipt"]]));
  expect(tokenReads()).toEqual([{ method: "GET", path: `/sales/${recorded._id}/receipt-token` }]);

  tokenResponse = () => Response.json({ message: "Receipt is no longer valid" }, { status: 410 });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await screen.findByRole("alert");
  expect(frames.printed).toHaveLength(1);
});

test("the sale details offer receipt, stub, or both", async () => {
  withAuth(<SalesHistory />);
  fireEvent.click((await screen.findAllByRole("button", { name: /Voir les détails/ }))[0]);
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Reçu et souche" }));
  await waitFor(() => expect(frames.printed).toEqual([["receipt"], ["stub"]]));
  expect(tokenReads()).toHaveLength(1);
});

test("on a phone one button follows the sale: add, see the cart, confirm; then back to the next customer", async () => {
  const { container } = withAuth(<MemoryRouter><NewSale /></MemoryRouter>);
  const bar = () => within(container.querySelector<HTMLElement>(".pos-checkout-bar")!).getByRole("button");
  await waitFor(() => expect(bar()).toHaveTextContent("Voir le panier"));
  expect(bar()).toBeDisabled();
  await fillCart(container);
  // Added: the article leaves the form, which waits for the next one.
  expect(screen.getByRole("combobox", { name: /article/i })).toHaveValue("");
  expect(container.querySelector(".pos-selected")).toBeNull();
  expect(container.querySelector('[name="quantity"]')).toHaveValue(null);
  expect(bar()).toHaveTextContent("Voir le panier");
  fireEvent.click(bar());
  expect(container.querySelector(".pos-grid")).toHaveAttribute("data-pane", "cart");
  fireEvent.click(bar());
  await waitFor(() => expect(posted()).toHaveLength(1));
  await waitFor(() => expect(container.querySelector(".pos-grid")).toHaveAttribute("data-pane", "entry"));
});
