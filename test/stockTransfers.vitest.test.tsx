import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../src/context/auth-context";
import i18n from "../src/i18n";
import { serverMessage } from "../src/i18n/serverMessages";
import { notificationTexts } from "../src/notifications/presentation";
import { parseQuantity } from "../src/stockTransfers/api";
import StockTransferButton from "../src/stockTransfers/StockTransferButton";
import type { Role } from "../src/types/auth";

const ID = "a".repeat(24);
const products = [
  { _id: "p1", name: "Sac à main", category: "Sacs", unit: "pcs", stock: 12, pending: 2, available: 10, whole: true },
  { _id: "p2", name: "Tissu", category: "Tissus", unit: "kg", stock: 2.5, pending: 0, available: 2.5, whole: false },
];
const transfer = (extra = {}) => ({
  _id: ID, number: "TR-20261228-ABC123", shopName: "Mitwaba", status: "pending", note: "Pour samedi", requestedByName: "Awa", requestedAt: "2026-12-28T10:00:00Z",
  items: [{ product: "p1", name: "Sac à main", unit: "pcs", quantity: 4, currentStock: 12, stockBefore: null, stockAfter: null }], reviewedByName: "", reviewedAt: null, reviewNote: "", ...extra,
});
const page = { page: 1, limit: 10, totalRecords: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false };

let rows: ReturnType<typeof transfer>[];
let shops: { _id: string; name: string; isActive: boolean }[];
let write: (path: string, body: Record<string, unknown>) => Response | Promise<Response>;
let sent: { method: string; path: string; body: Record<string, unknown>; key: string | null }[];
beforeEach(() => {
  localStorage.setItem("token", "t");
  rows = [transfer()];
  shops = [{ _id: "s1", name: "Mitwaba", isActive: true }];
  sent = [];
  write = () => Response.json({ data: transfer() }, { status: 201 });
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const path = url.pathname.slice(url.pathname.indexOf("/stock-transfers"));
    if (url.pathname.endsWith("/live")) return Response.json({ sales: 0, entries: 0, expenses: 0, closings: 0, transfers: 0 });
    if (init.method && init.method !== "GET") {
      const body = JSON.parse(String(init.body));
      sent.push({ method: init.method, path, body, key: new Headers(init.headers).get("X-Idempotency-Key") });
      return write(path, body);
    }
    if (path.endsWith("/products")) return Response.json({ data: products });
    if (path.endsWith("/shops")) return Response.json({ data: shops });
    const status = url.searchParams.get("status");
    const data = rows.filter((row) => !status || row.status === status);
    return Response.json({ data, pendingCount: rows.filter((row) => row.status === "pending").length, pagination: page });
  }));
});
afterEach(async () => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); await i18n.changeLanguage("fr"); });

const changed = vi.fn();
const show = (role: Role, at = "/new-sale") => {
  changed.mockClear();
  render(<AuthContext.Provider value={{ user: { id: "u", username: "x", email: "x@x.t", role }, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}>
    <MemoryRouter initialEntries={[at]}><StockTransferButton onStockChanged={changed} /></MemoryRouter></AuthContext.Provider>);
  return userEvent.setup();
};
const open = async (role: Role) => {
  const actor = show(role);
  await actor.click(await screen.findByRole("button", { name: /Transfert de stock/ }));
  return { actor, dialog: await screen.findByRole("dialog", { name: "Transfert de stock" }) };
};

test.each<Role>(["manager", "cashier_supervisor", "staff"])("%s does not see the transfers and nothing is asked to the server", (role) => {
  show(role);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

test("the stock manager asks for available articles only, within the stock, once", async () => {
  let finish!: (response: Response) => void;
  write = () => new Promise((resolve) => { finish = resolve; });
  const { actor, dialog } = await open("inventory_manager");
  const send = within(dialog).getByRole("button", { name: "Envoyer la demande" });
  await actor.selectOptions(await within(dialog).findByLabelText(/Magasin de destination/), "Mitwaba");
  await actor.type(within(dialog).getByRole("searchbox"), "SAC a");
  expect(within(dialog).queryByRole("button", { name: "Ajouter Tissu" })).not.toBeInTheDocument();
  await actor.click(within(dialog).getByRole("button", { name: "Ajouter Sac à main" }));
  const quantity = within(dialog).getByLabelText("Quantité de Sac à main");
  expect(send).toBeDisabled();
  await actor.type(quantity, "11"); // 12 in stock, 2 already asked for
  expect(within(dialog).getByRole("alert")).toHaveTextContent("Pas assez de stock : 10 pcs au plus");
  expect(send).toBeDisabled();
  for (const wrong of ["0", "1,5", "-2", "abc"]) {
    await actor.clear(quantity);
    await actor.type(quantity, wrong);
    expect(send).toBeDisabled();
  }
  await actor.clear(quantity);
  await actor.type(quantity, "10");
  expect(dialog).toHaveTextContent("Stock : 12 → 2 pcs");
  await actor.dblClick(send);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ method: "POST", path: "/stock-transfers", body: { shopId: "s1", items: [{ productId: "p1", quantity: 10 }], note: "" } });
  expect(sent[0].key).toMatch(/^[\w-]{16,}$/);
  await act(async () => finish(Response.json({ data: transfer() }, { status: 201 })));
  expect(await within(dialog).findByRole("button", { name: "Annuler ma demande" })).toBeInTheDocument();
  expect(changed).not.toHaveBeenCalled(); // asking moves no stock
});

test("a lost answer keeps the request and its key; a refusal is explained", async () => {
  write = () => { throw new TypeError("network"); };
  const { actor, dialog } = await open("inventory_manager");
  await actor.selectOptions(await within(dialog).findByLabelText(/Magasin de destination/), "Mitwaba");
  await actor.click(within(dialog).getByRole("button", { name: "Ajouter Tissu" }));
  await actor.type(within(dialog).getByLabelText("Quantité de Tissu"), "1,5");
  const send = within(dialog).getByRole("button", { name: "Envoyer la demande" });
  await actor.click(send);
  await within(dialog).findByRole("alert");
  write = () => Response.json({ code: "INSUFFICIENT_STOCK", error: "Stock insuffisant pour Tissu : 0.5 disponible(s)" }, { status: 409 });
  await actor.click(send);
  await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("Stock insuffisant pour Tissu : 0.5 disponible(s)"));
  expect(sent[1].key).toBe(sent[0].key);
  expect(sent[1].body.items).toEqual([{ productId: "p2", quantity: 1.5 }]);
  expect(within(dialog).getByLabelText("Quantité de Tissu")).toHaveValue("1,5");
});

test("without any shop the stock manager is told whom to ask", async () => {
  shops = [];
  const { dialog } = await open("inventory_manager");
  expect(await within(dialog).findByText(/Aucun magasin n'est encore défini/)).toBeInTheDocument();
});

test("the administrator sees the count, what the stock becomes, and confirms once", async () => {
  write = () => { rows = [transfer({ status: "approved", reviewedByName: "Patron", reviewedAt: "2026-12-28T11:00:00Z", items: [{ ...transfer().items[0], stockBefore: 12, stockAfter: 8 }] })]; return Response.json({ data: rows[0] }); };
  const { actor, dialog } = await open("admin");
  expect(screen.getByLabelText("1 demande en attente")).toHaveTextContent("1");
  const card = await within(dialog).findByRole("article", { name: /Mitwaba/ });
  for (const text of ["Awa", "4 pcs", "12 → 8", "Pour samedi", "En attente"]) expect(card).toHaveTextContent(text);
  await actor.type(within(card).getByLabelText(/Réponse/), "OK");
  await actor.dblClick(within(card).getByRole("button", { name: "Confirmer le transfert" }));
  expect(await within(dialog).findByText("Aucune demande en attente")).toBeInTheDocument();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ path: `/stock-transfers/${ID}/decision`, body: { decision: "approved", note: "OK" } });
  expect(changed).toHaveBeenCalled(); // the articles of the sale are read again
  await actor.click(within(dialog).getByRole("radio", { name: "Toutes" }));
  expect(await within(dialog).findByText(/Confirmé par Patron/)).toBeInTheDocument();
});

test("a request the stock no longer covers can only be refused; the server's reason stays on it", async () => {
  rows = [transfer({ items: [{ ...transfer().items[0], currentStock: 3 }] })];
  write = () => Response.json({ code: "ALREADY_DECIDED", error: "Cette demande n'est plus en attente" }, { status: 409 });
  const { actor, dialog } = await open("admin");
  const card = await within(dialog).findByRole("article");
  expect(card).toHaveTextContent("Il reste 3");
  expect(within(card).getByRole("button", { name: "Confirmer le transfert" })).toBeDisabled();
  await actor.click(within(card).getByRole("button", { name: "Refuser" }));
  expect(await within(card).findByRole("alert")).toHaveTextContent("n'est plus en attente");
  expect(changed).not.toHaveBeenCalled();
});

test("the notification opens the request over the sale, and closing it leaves the sale", async () => {
  rows = [transfer({ status: "rejected", reviewedByName: "Patron", reviewedAt: "2026-12-28T11:00:00Z", reviewNote: "Pas maintenant" })];
  const actor = show("admin", `/new-sale?transfer=${ID}`);
  const dialog = await screen.findByRole("dialog", { name: "Transfert de stock" });
  expect(await within(dialog).findByText(/Refusé par Patron/)).toHaveTextContent("Pas maintenant"); // already decided: still shown
  await actor.click(within(dialog).getByRole("button", { name: "Fermer" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  const text = notificationTexts(i18n.t, { type: "stock.transfer_requested", params: { requestedBy: "Awa", shopName: "Mitwaba", count: 2 } });
  expect(text).toEqual({ title: "Transfert de stock à approuver", body: "Awa demande un transfert vers Mitwaba (2 article(s))." });
});

test("the administrator defines the shops", async () => {
  write = (_path, body) => (body.isActive === false ? Response.json({ data: { ...shops[0], isActive: false } }) : body.name === "Kenya" ? Response.json({ data: { _id: "s2", name: "Kenya", isActive: true } }, { status: 201 }) : Response.json({ error: "Un magasin porte déjà ce nom" }, { status: 409 }));
  const { actor, dialog } = await open("admin");
  await actor.click(within(dialog).getByRole("radio", { name: "Magasins" }));
  await actor.type(await within(dialog).findByLabelText("Nom du magasin"), "mitwaba{Enter}");
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("porte déjà ce nom");
  await actor.clear(within(dialog).getByLabelText("Nom du magasin"));
  await actor.type(within(dialog).getByLabelText("Nom du magasin"), "Kenya{Enter}");
  await waitFor(() => expect(within(dialog).getAllByRole("listitem")).toHaveLength(2));
  await actor.click(within(within(dialog).getAllByRole("listitem")[1]).getByRole("button", { name: "Désactiver" }));
  expect(await within(dialog).findByRole("button", { name: "Réactiver" })).toBeInTheDocument();
});

test("quantities as people write them, and server messages in both languages", async () => {
  for (const [text, whole, value] of [["3", true, 3], [" 12 ", true, 12], ["2,5", false, 2.5], ["2.5", true, null], ["0", true, null], ["", true, null], ["1e3", false, null], ["0,0001", false, null]] as const) expect(parseQuantity(text, whole)).toBe(value);
  await i18n.changeLanguage("en");
  expect(serverMessage("Stock insuffisant pour Sac : 3 disponible(s)")).toBe("Not enough stock for Sac: 3 available");
  expect(serverMessage("Transfert impossible, stock insuffisant : Sac (demandé 6, disponible 5)")).toMatch(/^Transfer impossible/);
  expect(serverMessage("Sac n'est plus disponible. Actualisez la liste.")).toBe("Sac is no longer available. Refresh the list.");
});
