import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { AuthContext, type AuthContextValue } from "../src/context/auth-context";
import SaleEditApprovals from "../src/pages/admin/SaleEditApprovals";
import MyChangeRequests from "../src/components/approvals/MyChangeRequests";
import { announceApprovalChange, fieldChanges, isPendingApproval } from "../src/approvals/changeRequests";
import { serverMessage } from "../src/i18n/serverMessages";
import { serverUrl } from "../src/utils/constants";
import { setLanguage } from "../src/i18n";
import type { Role } from "../src/types/auth";

vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { toast } from "react-toastify";

const R1 = "64b7f0c2a1b2c3d4e5f60731";
const R2 = "64b7f0c2a1b2c3d4e5f60732";

const rateRequest = {
  _id: R1, action: "rate.create", resourceType: "exchangeRate", reference: "2850",
  before: { rate: 2800, notes: "", isActive: true }, after: { rate: 2850, notes: "Hausse du marché", isActive: true },
  reason: "Hausse du marché", status: "pending", requestedByName: "gerant", requestedByRole: "manager",
  requestedAt: "2026-12-21T08:00:00.000Z",
};
const deleteRequest = {
  _id: R2, action: "expense.delete", resourceType: "expense", reference: "EXP-701",
  before: { reason: "Transport", recipientName: "Kasongo", amount: 20, currency: "USD", status: "pending" }, after: null,
  status: "pending", requestedByName: "caisse", requestedByRole: "cashier_supervisor", requestedAt: "2026-12-21T09:00:00.000Z",
};

let pending: unknown[] = [];
let mine: unknown[] = [];
let decision: { status: number; body: unknown } = { status: 200, body: { success: true, message: "Modification approuvée et appliquée" } };
const calls: Array<{ url: string; method: string; body?: unknown }> = [];

const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const method = init?.method || "GET";
  calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (url === `${serverUrl}/sales/edit-approvals/pending`) return json(200, { success: true, data: [] });
  if (url === `${serverUrl}/approvals/pending`) return json(200, { success: true, data: pending });
  if (url.startsWith(`${serverUrl}/approvals/mine`)) return json(200, { success: true, data: mine });
  if (url.includes("/decision")) return json(decision.status, decision.body);
  return json(404, {});
});

function authValue(role: Role): AuthContextValue {
  return {
    token: "session-token", user: { id: `${role}-id`, username: `${role}-user`, email: `${role}@x.test`, role, isActive: true }, loading: false,
    setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn(async () => {}),
  };
}

const renderAs = (role: Role, ui: ReactNode, path = "/admin/sale-edit-approvals") => render(
  <AuthContext.Provider value={authValue(role)}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></AuthContext.Provider>
);

beforeEach(async () => {
  await setLanguage("fr");
  pending = [rateRequest, deleteRequest];
  mine = [];
  decision = { status: 200, body: { success: true, message: "Modification approuvée et appliquée" } };
  calls.length = 0;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

test("the administrator sees every pending change with its before and after values", async () => {
  renderAs("admin", <SaleEditApprovals />);
  const card = await screen.findByRole("article", { name: "Nouveau taux d'échange · 2850" });
  expect(within(card).getByText(/gerant/)).toBeInTheDocument();
  expect(within(card).getByText("Gestionnaire", { exact: false })).toBeInTheDocument();
  expect(within(card).getByText("1 USD = 2 800 FC".replace(/ /g, "\u202f"), { normalizer: (text) => text.replace(/\s/g, "\u202f") })).toBeInTheDocument();
  const removal = screen.getByRole("article", { name: "Supprimer / rejeter une sortie de caisse · EXP-701" });
  expect(within(removal).getByText("Approuver supprimera définitivement cet élément.")).toBeInTheDocument();
  expect(within(removal).getAllByText("Supprimé").length).toBeGreaterThan(0);
  expect(screen.getByRole("heading", { name: /Autres modifications/ })).toHaveTextContent("2");
});

test("approving sends the decision with the note and removes the request", async () => {
  renderAs("admin", <SaleEditApprovals />);
  const card = await screen.findByRole("article", { name: "Nouveau taux d'échange · 2850" });
  fireEvent.change(within(card).getByRole("textbox"), { target: { value: "Conforme au marché" } });
  await act(async () => { fireEvent.click(within(card).getByRole("button", { name: /Approuver et appliquer/ })); });

  const sent = calls.find((call) => call.url === `${serverUrl}/approvals/${R1}/decision`);
  expect(sent).toMatchObject({ method: "POST", body: { decision: "approved", note: "Conforme au marché" } });
  await waitFor(() => expect(screen.queryByRole("article", { name: "Nouveau taux d'échange · 2850" })).not.toBeInTheDocument());
  expect(toast.success).toHaveBeenCalledWith("Modification approuvée et appliquée");
});

test("a change that can no longer be applied stays in the queue with the reason", async () => {
  decision = { status: 409, body: { error: "La modification n'a pas pu être appliquée : Cannot validate a rejected expense" } };
  renderAs("admin", <SaleEditApprovals />);
  const card = await screen.findByRole("article", { name: "Supprimer / rejeter une sortie de caisse · EXP-701" });
  pending = [rateRequest, { ...deleteRequest, applyError: "Cannot validate a rejected expense" }];
  await act(async () => { fireEvent.click(within(card).getByRole("button", { name: /Approuver et appliquer/ })); });

  expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^La modification n'a pas pu être appliquée : /));
  const reloaded = await screen.findByRole("article", { name: "Supprimer / rejeter une sortie de caisse · EXP-701" });
  expect(await within(reloaded).findByRole("note")).toHaveTextContent("La dernière approbation n'a pas pu être appliquée");
});

test("the requester follows their own requests; administrators do not see the panel", async () => {
  mine = [
    { ...deleteRequest, status: "pending" },
    { ...rateRequest, _id: "64b7f0c2a1b2c3d4e5f60733", status: "rejected", reviewedByName: "admin", reviewedAt: "2026-12-21T10:00:00.000Z", reviewNote: "Taux trop élevé" },
  ];
  renderAs("manager", <MyChangeRequests resourceType="expense" />, "/");
  expect(await screen.findByRole("heading", { name: "Mes demandes d'approbation" })).toBeInTheDocument();
  expect(screen.getByText("1 demande attend la décision d'un administrateur.")).toBeInTheDocument();
  expect(screen.getByText(/Rejetée · par admin/)).toBeInTheDocument();
  expect(screen.getByText("“Taux trop élevé”")).toBeInTheDocument();
  expect(calls.some((call) => call.url === `${serverUrl}/approvals/mine?resourceType=expense`)).toBe(true);

  calls.length = 0;
  act(() => announceApprovalChange());
  await waitFor(() => expect(calls.some((call) => call.url.startsWith(`${serverUrl}/approvals/mine`))).toBe(true));
  cleanup();

  calls.length = 0;
  renderAs("admin", <MyChangeRequests resourceType="expense" />, "/");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByRole("heading", { name: "Mes demandes d'approbation" })).not.toBeInTheDocument();
  expect(calls.length).toBe(0);
});

test("helpers: 202 means queued, removals mark every field, server reasons are translated", async () => {
  expect(isPendingApproval({ status: 202 })).toBe(true);
  expect(isPendingApproval({ status: 200 })).toBe(false);
  expect(fieldChanges(deleteRequest).every((row) => row.changed)).toBe(true);
  expect(fieldChanges(rateRequest).filter((row) => row.changed).map((row) => row.field)).toEqual(["rate", "notes"]);
  await setLanguage("en");
  expect(serverMessage("La modification n'a pas pu être appliquée : Expense not found")).toMatch(/^The change could not be applied: /);
  expect(serverMessage("Une demande de modification est déjà en attente pour cet élément")).toBe("A change request is already pending for this item.");
});
