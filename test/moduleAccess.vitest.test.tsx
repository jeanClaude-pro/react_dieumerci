import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { RequireModule } from "../src/components/RequireModule";
import { AuthContext } from "../src/context/auth-context";
import AdminPanel from "../src/pages/admin/AdminPanel";
import NewSale from "../src/pages/NewSale";
import Products from "../src/pages/products/products";
import Rate from "../src/pages/Rate";
import Remboursements from "../src/pages/Remboursements";
import type { ModuleAccess, User } from "../src/types/auth";
import { serverUrl } from "../src/utils/constants";
import { SESSION_RECHECK_EVENT } from "../src/notifications/session";

const me: User = { id: "a1", username: "Patron", email: "patron@shop.test", role: "admin" };
const row = (id: string, username: string, role: string, access: ModuleAccess[] | null = null) => ({ _id: id, username, email: `${id}@shop.test`, role, isActive: true, access, createdAt: "2026-01-01" });
const sent: { url: string; body: { access: ModuleAccess[] | null } }[] = [];
let answer: (body: { access: ModuleAccess[] | null }) => Response;
let people: ReturnType<typeof row>[];
beforeEach(() => {
  localStorage.setItem("token", "t");
  sent.length = 0;
  people = [row("a1", "Patron", "admin"), row("u1", "Awa", "staff"), row("u2", "Ben", "cashier_supervisor"), row("u3", "Luc", "manager", [{ module: "/sales", actions: ["print"] }])];
  answer = ({ access }) => Response.json(row("u1", "Awa", "staff", access));
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === "PUT") { const body = JSON.parse(String(init.body)); sent.push({ url, body }); return answer(body); }
    if (url.endsWith("/users")) return Response.json(people);
    if (url.includes("/products")) return Response.json([{ _id: "p1", name: "Savon", availability: "in", price: 5, unit: "pcs", category: "Soins", status: "active" }]);
    if (url.includes("/exchange-rates/current")) return Response.json({ rate: 2850 });
    if (url.includes("/creditors/overview")) return Response.json({ creditors: [{ _id: "c1", name: "Rawbank", type: "bank", isActive: true, totalBorrowed: 1, totalRepaid: 0, remainingBalance: 1, period: { borrowed: 0, repaid: 0 } }], movements: [], summary: { borrowed: 0, repaid: 0, outstanding: 1 } });
    if (url.endsWith("/creditors")) return Response.json([{ _id: "c1", name: "Rawbank", type: "bank", isActive: true, totalBorrowed: 1, totalRepaid: 0, remainingBalance: 1 }]);
    if (url.includes("/history") && url.includes("creditors")) return Response.json({ creditor: { name: "Rawbank" }, loans: [], repayments: [], reconciliation: { borrowed: 1, repaid: 0, storedOutstanding: 1 } });
    return Response.json([]);
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

const as = (user: User, page: React.ReactNode) => render(
  <MemoryRouter><AuthContext.Provider value={{ user, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}>{page}</AuthContext.Provider></MemoryRouter>);
const given = (...access: [string, ...string[]][]): User => ({ id: "u", username: "x", email: "x@x.t", role: "staff", access: access.map(([module, ...actions]) => ({ module, actions })) });

const choose = async (id: string) => {
  as(me, <AdminPanel />);
  const actor = userEvent.setup();
  await screen.findByText("Awa");
  await actor.click(screen.getByRole("tab", { name: "Accès" }));
  await actor.selectOptions(screen.getByRole("combobox", { name: "Utilisateur" }), id);
  return actor;
};
const box = (name: string | RegExp) => screen.getByRole("checkbox", { name });

test("the modules carry the names of the menu, with their actions under them, and are saved exactly as ticked", async () => {
  const actor = await choose("u1");
  for (const name of [/^Nouvelle vente/, /^Entrée de caisse/, /^Historique des ventes/, /^Articles/, /^Clôture de caisse/]) expect(box(name)).not.toBeChecked();
  for (const name of [/^Administration/, /^Tableau de bord/, /^Journal d'audit/]) expect(screen.queryByRole("checkbox", { name })).not.toBeInTheDocument();
  expect(box("Enregistrer une vente")).toBeDisabled();

  await actor.click(box(/^Nouvelle vente/));
  expect(screen.getByRole("radio", { name: /Personnalisé/ })).toBeChecked();
  expect(box("Enregistrer une vente")).toBeChecked();
  expect(box("Modifier le prix")).not.toBeChecked();
  await actor.click(box("Modifier le prix"));
  await actor.click(box(/^Articles/));
  await actor.click(box("Enregistrer une livraison"));
  await actor.click(box(/^Clients/));
  expect(sent).toHaveLength(0);
  await actor.click(screen.getByRole("button", { name: "Enregistrer" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Enregistrer" })).toBeDisabled());
  expect(sent).toEqual([{ url: `${serverUrl}/users/u1/access`, body: { access: [{ module: "/", actions: ["sell", "price"] }, { module: "/products", actions: ["restock"] }, { module: "/customers", actions: [] }] } }]);
  expect(box(/^Clients/)).toBeChecked();
});

test("by role shows the role's own access; customising starts from it and can be undone", async () => {
  const actor = await choose("u2");
  expect(screen.getByRole("radio", { name: /Selon le rôle/ })).toBeChecked();
  expect(box(/^Validation paiement/)).toBeChecked();
  expect(box(/^Clôture de caisse/)).toBeChecked();
  expect(screen.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  await actor.click(box(/^Rapports & analytique/));
  expect(screen.getByText(/trésorerie nette/)).toBeInTheDocument(); // whoever counts would see the expected cash
  expect(box(/^Validation paiement/)).toBeChecked();
  await actor.click(screen.getByRole("button", { name: "Annuler" }));
  expect(screen.getByRole("radio", { name: /Selon le rôle/ })).toBeChecked();
  expect(box(/^Rapports & analytique/)).not.toBeChecked();
});

test("back to the role sends no list, and a refusal keeps the choice on screen", async () => {
  const actor = await choose("u3");
  expect(box("Réimprimer un reçu")).toBeChecked();
  expect(box("Modifier une vente (avec approbation)")).not.toBeChecked();
  answer = () => Response.json({ message: "Action non autorisée sur ce compte" }, { status: 403 });
  await actor.click(screen.getByRole("radio", { name: /Selon le rôle/ }));
  await actor.click(screen.getByRole("button", { name: "Enregistrer" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Action non autorisée");
  expect(sent[0].body).toEqual({ access: null });
  expect(screen.getByRole("radio", { name: /Selon le rôle/ })).toBeChecked();
});

test("without the sale, the price means nothing; an administrator has no boxes", async () => {
  const actor = await choose("u3");
  await actor.click(box(/^Nouvelle vente/));
  await actor.click(box("Enregistrer une vente"));
  expect(box("Modifier le prix")).not.toBeChecked();
  expect(box("Modifier le prix")).toBeDisabled();
  await actor.selectOptions(screen.getByRole("combobox", { name: "Utilisateur" }), "a1");
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(screen.getByText(/toujours accès à tout/)).toBeInTheDocument();
});

test("a page opens with its module only, whatever the role", () => {
  as(given(["/customers"]), <><RequireModule module="/customers">clients</RequireModule><RequireModule module="/sales">ventes</RequireModule></>);
  expect(screen.getByText("clients")).toBeInTheDocument();
  expect(screen.queryByText("ventes")).not.toBeInTheDocument();
  expect(screen.getByText(/pas autorisé/)).toBeInTheDocument();
});

test("New sale shows the sale and the transfer to whom each was given", async () => {
  as(given(["/", "transfer"]), <NewSale />);
  expect(await screen.findByRole("button", { name: /Transfert de stock/ })).toBeInTheDocument();
  expect(screen.getByText(/pas le droit d'enregistrer une vente/)).toBeInTheDocument();
  expect(document.querySelector(".pos-grid")).toBeNull();
  cleanup();
  as(given(["/", "sell"]), <NewSale />);
  await waitFor(() => expect(document.querySelector(".pos-grid")).not.toBeNull());
  expect(screen.queryByRole("button", { name: /Transfert de stock/ })).not.toBeInTheDocument();
});

test("each button of Articles follows its own action; corrections stay with administrators", async () => {
  as(given(["/products"]), <Products />);
  expect(await screen.findByText("Savon")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Ajouter|Fiche|Mouvement|Modifier/ })).not.toBeInTheDocument();
  cleanup();
  as(given(["/products", "restock"]), <Products />);
  const actor = userEvent.setup();
  await screen.findByText("Savon");
  const buttons = within(screen.getByRole("table")).getAllByRole("button");
  expect(buttons).toHaveLength(2); // details, delivery
  await actor.click(buttons[1]);
  expect(within(screen.getByRole("dialog")).queryByRole("radiogroup")).not.toBeInTheDocument();
  await actor.type(within(screen.getByRole("dialog")).getByRole("spinbutton"), "3");
  expect(document.body).not.toHaveTextContent(/undefined|NaN|\b1[03]\b/); // neither the stock nor what it becomes
});

test("rates and debts can be looked at without being changed", async () => {
  as(given(["/rate"]), <Rate />);
  await screen.findByRole("heading", { name: /Historique/ });
  expect(document.querySelector(".rate-form")).toBeNull();
  cleanup();
  as(given(["/remboursements", "loan"]), <Remboursements />);
  await userEvent.setup().click(await screen.findByRole("button", { name: /Rawbank/ }));
  expect(await screen.findByLabelText(/Montant/)).toBeInTheDocument();
  expect(document.querySelector("#creditor-name")).toBeNull();
});

test("a refusal by the server asks for the session again, once for a burst", async () => {
  const native = vi.fn(async () => Response.json({ code: "ACCESS_DENIED" }, { status: 403 }));
  vi.stubGlobal("fetch", native);
  vi.resetModules();
  await import("../src/lib/authFetchInterceptor");
  const recheck = vi.fn();
  window.addEventListener(SESSION_RECHECK_EVENT, recheck);
  await Promise.all([fetch(`${serverUrl}/sales`), fetch(`${serverUrl}/entries`), fetch("https://elsewhere.test/x")]);
  await waitFor(() => expect(recheck).toHaveBeenCalledTimes(1));
  await fetch(`${serverUrl}/sales`);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(recheck).toHaveBeenCalledTimes(1);
  window.removeEventListener(SESSION_RECHECK_EVENT, recheck);
});
