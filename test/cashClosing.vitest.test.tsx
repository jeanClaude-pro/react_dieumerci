import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../src/context/auth-context";
import { notificationTexts } from "../src/notifications/presentation";
import CashClosing from "../src/pages/cashClosing/CashClosing";
import i18n from "../src/i18n";
import type { Role } from "../src/types/auth";

type Handler = (method: string, path: string, body: Record<string, unknown> | null, headers: Headers) => unknown;
const calls: { method: string; path: string; body: Record<string, unknown> | null; headers: Headers }[] = [];
let handler: Handler;
const ID = "a".repeat(24);

beforeEach(() => {
  localStorage.setItem("token", "t");
  calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url);
    const call = { method: init.method ?? "GET", path: pathname.replace("/api", "") + search, body: init.body ? JSON.parse(String(init.body)) : null, headers: new Headers(init.headers) };
    calls.push(call);
    const answer = await handler(call.method, call.path, call.body, call.headers);
    return answer instanceof Response ? answer : Response.json(answer ?? {});
  }));
});
afterEach(async () => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); await i18n.changeLanguage("fr"); });

const open = (role: Role, path = "/reports/cash-closing") => {
  const user = { id: "u1", username: "Awa", email: "awa@shop.test", role };
  render(<MemoryRouter initialEntries={[path]}><AuthContext.Provider value={{ user, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}><CashClosing /></AuthContext.Provider></MemoryRouter>);
  return userEvent.setup();
};
const sent = (method: string, path: string) => calls.filter((call) => call.method === method && call.path === path);

const own = (extra = {}) => ({
  id: ID, businessDate: "2026-12-22", status: "submitted", declaredByName: "Awa", physicalCashUSD: 4000, physicalCashFC: 0,
  normalizedPhysicalCashUSD: 4000, normalizedPhysicalCashFC: 11200000, exchangeRate: 2800, observations: "", submittedAt: "2026-12-22T16:00:00Z",
  validatedAt: null, rejectionReason: "", correctionPending: false, ...extra,
});
const today = (extra = {}) => ({ businessDate: "2026-12-22", rate: { rate: 2800, effectiveFrom: null }, closing: null, canCorrect: false, canResubmit: false, draft: null, rejected: [], ...extra });

test("the supervisor counts, checks the preview, confirms, and sends once", async () => {
  let state = today();
  let answer!: (value: unknown) => void;
  handler = (method, path) => {
    if (path === "/cash-closings/today") return state;
    if (method === "POST" && path === "/cash-closings") return new Promise((resolve) => { answer = resolve; });
    return { data: [] };
  };
  const actor = open("cashier_supervisor");
  await screen.findByLabelText(/Dollars/);
  expect(screen.getByRole("button", { name: "Envoyer" })).toBeDisabled();
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  await actor.type(screen.getByLabelText(/Dollars/), "4 000");
  expect(document.body).not.toHaveTextContent(/\bFC\b|francs?/i);
  expect(screen.getByText(/mardi 22 décembre 2026/)).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/théorique|Écart|Trésorerie/);

  await actor.click(screen.getByRole("button", { name: "Envoyer" }));
  const dialog = await screen.findByRole("dialog");
  expect(sent("POST", "/cash-closings")).toHaveLength(0);
  expect(dialog).toHaveTextContent("$4,000.00");
  expect(dialog).not.toHaveTextContent(/\bFC\b|francs?/i);
  await actor.dblClick(within(dialog).getByRole("button", { name: "Confirmer et envoyer" }));
  expect(sent("POST", "/cash-closings")).toHaveLength(1);
  expect(sent("POST", "/cash-closings")[0].body).toEqual({ physicalCashUSD: 4000, observations: "" });
  state = today({ closing: own(), canCorrect: true });
  await act(async () => answer({ closing: own() }));
  expect(await screen.findByText("C'est envoyé, merci !")).toBeInTheDocument();
  expect(screen.queryByLabelText(/Dollars/)).not.toBeInTheDocument();
});

test("after a lost connection the same request is sent again, never a new one", async () => {
  let online = false;
  handler = (method, path) => {
    if (path === "/cash-closings/today") return today();
    if (method === "POST") { if (!online) throw new TypeError("Failed to fetch"); return { closing: own() }; }
    return { data: [] };
  };
  const actor = open("cashier_supervisor");
  await actor.type(await screen.findByLabelText(/Dollars/), "0");
  await actor.click(screen.getByRole("button", { name: "Envoyer" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Vous déclarez une caisse vide.");
  await actor.click(within(dialog).getByRole("button", { name: "Confirmer et envoyer" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("rien n'est confirmé");
  online = true;
  await actor.click(within(dialog).getByRole("button", { name: "Confirmer et envoyer" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const keys = sent("POST", "/cash-closings").map((call) => call.headers.get("X-Idempotency-Key"));
  expect(keys).toHaveLength(2);
  expect(keys[0]).toMatch(/^[\w-]{16,}$/);
  expect(keys[1]).toBe(keys[0]);
});

test("invalid amounts are explained, a note is optional, and nothing else is asked", async () => {
  handler = (_method, path) => (path === "/cash-closings/today" ? today() : { data: [], draft: {} });
  const actor = open("cashier_supervisor");
  const usd = await screen.findByLabelText(/Dollars/);
  await actor.type(usd, "-5");
  expect(usd).toHaveAccessibleDescription(/Montant invalide/);
  await actor.clear(usd);
  await actor.type(usd, "12,5");
  expect(screen.queryByLabelText(/Observations/)).not.toBeInTheDocument();
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  await actor.click(screen.getByRole("button", { name: "Ajouter une note" }));
  await actor.type(screen.getByLabelText(/Observations/), "Billet déchiré");
  await actor.click(screen.getByRole("button", { name: "Envoyer" }));
  await actor.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirmer et envoyer" }));
  await waitFor(() => expect(sent("POST", "/cash-closings")[0].body).toEqual({ physicalCashUSD: 12.5, observations: "Billet déchiré" }));
});

test("a correction needs a reason and is presented as a request", async () => {
  handler = (method, path) => {
    if (path === "/cash-closings/today") return today({ closing: own(), canCorrect: true });
    if (method === "POST") return Response.json({ pendingApproval: true }, { status: 202 });
    return { data: [] };
  };
  const actor = open("cashier_supervisor");
  await actor.click(await screen.findByRole("button", { name: "Une erreur ? Demander une correction" }));
  const usd = screen.getByLabelText(/Dollars/);
  expect(usd).toHaveValue("4000");
  await actor.clear(usd);
  await actor.type(usd, "2600");
  await actor.click(screen.getByRole("button", { name: "Envoyer" }));
  const dialog = await screen.findByRole("dialog");
  const send = within(dialog).getByRole("button", { name: "Envoyer la demande" });
  expect(send).toBeDisabled();
  await actor.type(within(dialog).getByLabelText(/Motif de la correction/), "Billet oublié");
  await actor.click(send);
  await waitFor(() => expect(sent("POST", `/cash-closings/${ID}/correction`)[0].body).toEqual({ physicalCashUSD: 2600, observations: "", reason: "Billet oublié" }));
});

test("a rejected count is redone from empty boxes, with the administrator's reason", async () => {
  handler = (_method, path) => (path === "/cash-closings/today" ? today({ rejected: [own({ status: "rejected", businessDate: "2026-12-21", rejectionReason: "Recomptez" })] }) : { data: [] });
  const actor = open("cashier_supervisor");
  expect(await screen.findByText("Recomptez")).toBeInTheDocument();
  await actor.click(screen.getByRole("button", { name: "Compter à nouveau" }));
  expect(screen.getAllByLabelText(/Dollars/)[0]).toHaveValue("");
});

test("without an exchange rate the closing cannot be sent", async () => {
  handler = (_method, path) => (path === "/cash-closings/today" ? today({ rate: null }) : { data: [] });
  const actor = open("cashier_supervisor");
  await actor.type(await screen.findByLabelText(/Dollars/), "1");
  expect(screen.getByRole("button", { name: "Envoyer" })).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("Aucun taux");
});

// ------------------------------------------------------- administrator

const zero = { count: 0, usd: 0, nativeUSD: 0, nativeFC: 0 };
const full = (extra = {}) => ({
  _id: ID, businessDate: "2026-12-21", status: "validated", declaredByName: "Awa", physicalCashUSD: 4850, physicalCashFC: 0, normalizedPhysicalCashUSD: 4850,
  normalizedPhysicalCashFC: 13580000, expectedPhysicalCashUSD: 5000, expectedPhysicalCashFC: 14000000, discrepancyUSD: -350, discrepancyFC: -980000,
  nativeDiscrepancyUSD: -350, nativeDiscrepancyFC: 0, currencySplitReliable: true, outcome: "shortage", reviewRequired: false, revision: 1,
  submittedAt: "2026-12-21T16:00:00Z", validatedAt: "2026-12-21T17:00:00Z", carryForwardStatus: "eligible", carryForwardBusinessDate: null, exchangeRateSnapshot: { rate: 2800 },
  observations: "", theoreticalNetCashUSD: 5200, theoreticalNetCashFC: 14560000, expectedNativeUSD: 5000, expectedNativeFC: 0, rateValuationUSD: 0, validatedByName: "Patron",
  rejectedByName: "", rejectionReason: "", carriedForwardUSD: null, carriedForwardFC: null, carriedForwardByName: "", carriedForwardAt: null,
  breakdown: { netCash: { sales: 5200, entries: 0, expenses: 0, netUSD: 5200 }, openingKnown: true, opening: zero, cashSales: { count: 3, usd: 5000, nativeUSD: 5000, nativeFC: 0 }, cashEntries: zero, cashExpenses: zero,
    awaitingPayment: zero, awaitingExpenses: zero, nonCashSales: { ...zero, usd: 200, count: 1 }, nonCashEntries: zero, nonCashExpenses: zero },
  ...extra,
});
const detail = (closing: ReturnType<typeof full>, extra = {}) => ({
  today: "2026-12-22", closing, live: { theoreticalNetCashUSD: 5200, expectedNativeUSD: 5000, expectedNativeFC: 0 }, correctionPending: false,
  carryForward: { destinationDate: "2026-12-22", lastDate: "2027-01-22", entries: [] }, events: [], ...extra,
});
const pagination = { page: 1, limit: 15, totalRecords: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false };
const adminApi = (current: () => ReturnType<typeof detail>, action?: Handler): Handler => (method, path, body, headers) => {
  if (method === "POST") return action?.(method, path, body, headers);
  if (path.startsWith("/cash-closings?")) return { today: "2026-12-22", data: [current().closing], pagination };
  if (path === "/cash-closings/supervisors") return { data: [{ _id: "b".repeat(24), name: "Awa" }] };
  return current();
};

test("the administrator sees the comparison in words, not only in colours", async () => {
  handler = adminApi(() => detail(full()));
  open("admin");
  const latest = await screen.findByRole("region", { name: /Dernière clôture/ });
  for (const text of ["Caisse d'ouverture", "Trésorerie nette", "$5,200.00", "Caisse physique déclarée", "$4,850.00", "Clôture de caisse", "−$350.00", "Sous la nette", "Validée", "À décider"]) {
    expect(latest).toHaveTextContent(text);
  }
  const row = within(await screen.findByRole("table")).getAllByRole("row")[1];
  expect(row).toHaveTextContent(/\$5,200\.00.*\$4,850\.00.*−\$350\.00.*Sous la nette/);
});

test("everything is in dollars; only a closing made earlier still shows its francs", async () => {
  let current = detail(full({ breakdown: { ...full().breakdown, cashSales: { count: 3, usd: 5000, nativeUSD: 4000, nativeFC: 2800000 } }, currencySplitReliable: false }));
  handler = adminApi(() => current);
  open("admin", `/reports/cash-closing?closing=${ID}`);
  await within(await screen.findByRole("dialog")).findByText("Contenu de la caisse", { selector: "th" });
  const amounts = () => within(screen.getByRole("dialog")).getAllByRole("row").flatMap((row) => row.querySelector("td")?.textContent ?? []);
  expect(amounts()).toEqual([
    "$4,850.00", "$5,200.00", "−$350.00", // counted − net cash = closing
    "$0.00", "$5,000.00", "$0.00", "$0.00", "$5,000.00", "−$150.00", // the drawer, and what stays unexplained
  ]);
  expect(document.body).not.toHaveTextContent(/\bFC\b|francs?|devise/i);
  cleanup();
  current = detail(full({ status: "submitted", carryForwardStatus: "none", physicalCashUSD: 3350, physicalCashFC: 4200000 }), { live: { theoreticalNetCashUSD: 5200, expectedNativeUSD: 5000, expectedNativeFC: 0 } });
  const actor = open("admin", `/reports/cash-closing?closing=${ID}`);
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText(/\$3,350\.00 \+ 4.200.000 FC/)).toBeInTheDocument();
  expect(amounts().slice(0, 3)).toEqual(["$4,850.00", "$5,200.00", "−$350.00"]);
  await actor.click(within(dialog).getByRole("button", { name: "Corriger le comptage" }));
  expect(screen.getByLabelText(/Dollars/)).toHaveValue("4850");
});

test("filters are applied by the server and restart at the first page", async () => {
  handler = adminApi(() => detail(full()));
  const actor = open("admin");
  await actor.selectOptions(await screen.findByLabelText("Statut"), "rejected");
  await actor.selectOptions(screen.getByLabelText("Comptée par"), "b".repeat(24));
  await waitFor(() => expect(calls.at(-1)!.path).toContain(`supervisor=${"b".repeat(24)}`));
  expect(calls.at(-1)!.path).toMatch(/page=1&.*status=rejected/);
});

const settle = async (actor: ReturnType<typeof userEvent.setup>) => {
  await actor.click(await screen.findByRole("button", { name: "Décider de cette caisse" }));
  return screen.getByRole("dialog", { name: "Que devient cette caisse ?" });
};

test("the cash becomes the next day's entry: explained, sent once, then linked", async () => {
  let state = detail(full());
  let finish!: (value: unknown) => void;
  handler = adminApi(() => state, () => new Promise((resolve) => { finish = resolve; }));
  const actor = open("admin", `/reports/cash-closing?closing=${ID}`);
  const dialog = await settle(actor);
  for (const text of ["$4,850.00", "mardi 22 décembre 2026", "Ce n'est pas une nouvelle recette"]) expect(dialog).toHaveTextContent(text);
  expect(within(dialog).getByRole("radio", { name: /Entrée du lendemain/ })).toBeChecked();
  await actor.dblClick(within(dialog).getByRole("button", { name: "Confirmer l'entrée" }));
  expect(sent("POST", `/cash-closings/${ID}/carry-forward`).map((call) => call.body)).toEqual([{}]);
  state = detail(full({ carryForwardStatus: "carried_forward", carryForwardBusinessDate: "2026-12-22", carriedForwardUSD: 4850, carriedForwardFC: 0, carriedForwardByName: "Patron", carriedForwardAt: "2026-12-22T06:00:00Z" }),
    { carryForward: { destinationDate: "2026-12-22", lastDate: "2027-01-22", entries: [{ _id: "e", entryId: "REPORT-2026-12-21-2026-12-22-USD", status: "active", enteredAmount: 4850, enteredCurrency: "USD" }] } });
  await act(async () => finish({ closing: state.closing }));
  expect(await screen.findByRole("link", { name: "REPORT-2026-12-21-2026-12-22-USD" })).toHaveAttribute("href", "/entryhistory?date=2026-12-22");
  expect(screen.queryByRole("button", { name: "Décider de cette caisse" })).not.toBeInTheDocument();
});

test("a day is chosen on the calendar; a day already open asks for a reason", async () => {
  let refusals = 1;
  handler = adminApi(() => detail(full()), () => (refusals-- > 0
    ? Response.json({ code: "OPENING_EXISTS", error: "Ce jour a déjà une caisse d'ouverture : confirmez pour y ajouter ce montant et indiquez le motif" }, { status: 409 }) : { closing: full() }));
  const actor = open("admin", `/reports/cash-closing?closing=${ID}`);
  const dialog = await settle(actor);
  await actor.click(within(dialog).getByRole("radio", { name: /Entrée d'un autre jour/ }));
  const day = within(dialog).getByLabelText(/Jour où cet argent/);
  expect(day).toHaveAttribute("min", "2026-12-22");
  const confirm = within(dialog).getByRole("button", { name: "Confirmer l'entrée" });
  fireEvent.change(day, { target: { value: "2026-12-21" } });
  expect(confirm).toBeDisabled();
  fireEvent.change(day, { target: { value: "2026-12-26" } });
  expect(dialog).toHaveTextContent("samedi 26 décembre 2026");
  await actor.click(confirm);
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("déjà une caisse d'ouverture");
  expect(confirm).toBeDisabled();
  await actor.type(within(dialog).getByLabelText(/Motif/), "Week-end");
  await actor.click(confirm);
  await waitFor(() => expect(sent("POST", `/cash-closings/${ID}/carry-forward`).map((call) => call.body)).toEqual([
    { destinationDate: "2026-12-26" }, { destinationDate: "2026-12-26", confirmDestination: true, reason: "Week-end" }]));
});

test("the cash is marked as taken, with an optional note", async () => {
  let state = detail(full());
  handler = adminApi(() => state, () => { state = detail(full({ carryForwardStatus: "withdrawn", withdrawnByName: "Patron", withdrawnAt: "2026-12-21T18:00:00Z", withdrawalNote: "Banque" })); return { closing: state.closing }; });
  const actor = open("admin", `/reports/cash-closing?closing=${ID}`);
  const dialog = await settle(actor);
  await actor.click(within(dialog).getByRole("radio", { name: /Marquer comme retirée/ }));
  expect(dialog).toHaveTextContent("Aucune entrée et aucune dépense");
  await actor.type(within(dialog).getByLabelText(/Note/), "Banque");
  await actor.click(within(dialog).getByRole("button", { name: "Confirmer le retrait" }));
  await waitFor(() => expect(sent("POST", `/cash-closings/${ID}/withdraw`)[0].body).toEqual({ note: "Banque" }));
  expect(await screen.findByText(/noté par Patron/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Remettre en caisse" })).toBeEnabled();
});

test("a closing to review cannot be validated before its audited revision", async () => {
  handler = adminApi(() => detail(full({ status: "submitted", carryForwardStatus: "none", reviewRequired: true }), { live: { theoreticalNetCashUSD: 5230, expectedNativeUSD: 5030, expectedNativeFC: 0 } }), () => ({ closing: full() }));
  const actor = open("admin", `/reports/cash-closing?closing=${ID}`);
  expect(await screen.findByRole("button", { name: "Valider" })).toBeDisabled();
  await actor.click(screen.getByRole("button", { name: "Réviser le rapprochement" }));
  const dialog = screen.getByRole("dialog", { name: "Réviser le rapprochement" });
  expect(dialog).toHaveTextContent(/Trésorerie nette — .*\$5,200\.00.*Trésorerie nette — .*\$5,230\.00.*\$5,030\.00/);
  await actor.type(within(dialog).getByLabelText(/Motif/), "Entrée corrigée");
  await actor.click(within(dialog).getByRole("button", { name: "Réviser le rapprochement" }));
  await waitFor(() => expect(sent("POST", `/cash-closings/${ID}/reconcile`)[0].body).toEqual({ reason: "Entrée corrigée" }));
});

test("a refusal by the server stays visible in the dialog", async () => {
  handler = adminApi(() => detail(full({ status: "submitted", carryForwardStatus: "none" })), () => Response.json({ code: "CORRECTION_PENDING", error: "Une demande de correction est en attente; traitez-la d'abord" }, { status: 409 }));
  await i18n.changeLanguage("en");
  const actor = open("admin", `/reports/cash-closing?closing=${ID}`);
  await actor.click(await screen.findByRole("button", { name: "Validate" }));
  const dialog = screen.getByRole("dialog", { name: "Validate the closing" });
  await actor.click(within(dialog).getByRole("button", { name: "Validate" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("A correction request is pending");
});

test("the notification says the outcome and amount inside the application", () => {
  const text = (outcome: string, amountUSD: number) => notificationTexts(i18n.t, { type: "cash.closing_submitted", params: { businessDate: "2026-12-21", outcome, amountUSD, actor: "Awa" } });
  expect(text("shortage", 150).title).toBe("Clôture de caisse soumise");
  expect(text("shortage", 150).body).toContain("$150.00 en dessous de la trésorerie nette");
  expect(text("balanced", 0).body).toContain("Égale à la nette");
});

test("the closing explains money given on another day; earlier closings show nothing", async () => {
  const base = full();
  let current = detail(full({ breakdown: { ...base.breakdown, toHandOver: { count: 2, usd: 40, nativeUSD: 30, nativeFC: 28000 }, earlierHandedOver: { count: 1, usd: 15, nativeUSD: 15, nativeFC: 0 } } }));
  handler = adminApi(() => current);
  open("admin", `/reports/cash-closing?closing=${ID}`);
  const buttons = await screen.findAllByRole("button", { name: /Examiner/ });
  fireEvent.click(buttons[0]);
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText(/2 dépenses validées non remises : \$40\.00/)).toBeInTheDocument();
  expect(within(dialog).getByText(/1 dépense d'un jour précédent remise ce jour : \$15\.00/)).toBeInTheDocument();
  cleanup();
  current = detail(base);
  open("admin");
  fireEvent.click((await screen.findAllByRole("button", { name: /Examiner/ }))[0]);
  await within(await screen.findByRole("dialog")).findByText("Contenu de la caisse", { selector: "th" });
  expect(document.body).not.toHaveTextContent(/non remise/);
});

test("the supervisor is reminded of receipts not scanned before counting", async () => {
  let state: object = today({ receiptsToScan: 3 });
  handler = (_method, path) => (path === "/cash-closings/today" ? state : { data: [] });
  open("cashier_supervisor");
  expect(await screen.findByText("3 reçus de dépense imprimés ne sont pas encore scannés.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Scanner les reçus" })).toHaveAttribute("href", "/payment-approval");
  cleanup();
  state = today({ receiptsToScan: 0 });
  open("cashier_supervisor");
  await screen.findByLabelText(/Dollars/);
  expect(document.body).not.toHaveTextContent(/pas encore scanné/);
});

// ------------------------------------------------- the administrator counts

test("the administrator counts today's cash, checks it, sends it once and sees the difference", async () => {
  let state: object = today({ receiptsToScan: 2 });
  let current = detail(full());
  const api = adminApi(() => current, () => { state = today({ closing: own() }); current = detail(full({ businessDate: "2026-12-22", status: "submitted", declaredByName: "Patron", outcome: "surplus", discrepancyUSD: 30 })); return { closing: own() }; });
  handler = (method, path, body, headers) => (path === "/cash-closings/today" ? state : api(method, path, body, headers));
  const actor = open("admin");
  const card = await screen.findByRole("region", { name: "La caisse d'aujourd'hui n'est pas encore comptée" });
  expect(screen.queryByLabelText(/Dollars/)).not.toBeInTheDocument();
  await actor.click(within(card).getByRole("button", { name: "Compter la caisse" }));
  expect(screen.getByText("2 reçus de dépense imprimés ne sont pas encore scannés.")).toBeInTheDocument();
  await actor.type(screen.getByLabelText(/Dollars/), "4030");
  await actor.click(screen.getByRole("button", { name: "Envoyer" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("$4,030.00");
  expect(dialog).toHaveTextContent("Vous pourrez encore corriger ce comptage");
  expect(dialog).not.toHaveTextContent("demande l'accord d'un administrateur");
  await actor.dblClick(within(dialog).getByRole("button", { name: "Confirmer et envoyer" }));
  await waitFor(() => expect(screen.getByRole("region", { name: /Dernière clôture — mardi 22 décembre 2026/ })).toHaveTextContent("Au-dessus de la nette"));
  expect(sent("POST", "/cash-closings")).toHaveLength(1);
  expect(sent("POST", "/cash-closings")[0].body).toEqual({ physicalCashUSD: 4030, observations: "" });
  expect(sent("POST", "/cash-closings")[0].headers.get("X-Idempotency-Key")).toMatch(/^[\w-]{16,}$/);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Compter la caisse" })).not.toBeInTheDocument());
  expect(screen.queryByLabelText(/Dollars/)).not.toBeInTheDocument();
});

test("the administrator can leave the count, or redo a rejected one", async () => {
  let state: object = today();
  const api = adminApi(() => detail(full()), () => ({ closing: own() }));
  handler = (method, path, body, headers) => (path === "/cash-closings/today" ? state : api(method, path, body, headers));
  let actor = open("admin");
  await actor.click(await screen.findByRole("button", { name: "Compter la caisse" }));
  await actor.click(screen.getByRole("button", { name: "Annuler" }));
  expect(screen.queryByLabelText(/Dollars/)).not.toBeInTheDocument();
  expect(calls.some((call) => call.method === "POST")).toBe(false);
  cleanup();
  state = today({ closing: own({ status: "rejected", rejectionReason: "Recompter" }), canResubmit: true });
  actor = open("admin");
  await screen.findByRole("region", { name: "Le comptage d'aujourd'hui a été rejeté" });
  await actor.click(screen.getByRole("button", { name: "Compter à nouveau" }));
  expect(screen.getByLabelText(/Dollars/)).toHaveValue("");
  await actor.type(screen.getByLabelText(/Dollars/), "4000");
  await actor.click(screen.getByRole("button", { name: "Envoyer" }));
  await actor.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirmer et envoyer" }));
  await waitFor(() => expect(sent("POST", `/cash-closings/${ID}/resubmit`)[0].body).toEqual({ physicalCashUSD: 4000, observations: "" }));
});

test("a day already closed offers the administrator no second count", async () => {
  const api = adminApi(() => detail(full()));
  handler = (method, path, body, headers) => (path === "/cash-closings/today" ? today({ closing: own() }) : api(method, path, body, headers));
  open("admin");
  await screen.findByRole("region", { name: /Dernière clôture/ });
  expect(sent("GET", "/cash-closings/today")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /Compter/ })).not.toBeInTheDocument();
});
