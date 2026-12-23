import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../src/context/auth-context";
import AdminPanel from "../src/pages/admin/AdminPanel";
import type { User } from "../src/types/auth";
import { ageOn, emptyDetails, readDetails, shopToday } from "../src/userDetails/details";

const me: User = { id: "a1", username: "Patron", email: "patron@shop.test", role: "admin" };
const row = (id: string, username: string, details?: object) => ({ _id: id, username, email: `${username.toLowerCase()}@shop.test`, role: "staff", isActive: true, permissions: [], actionPermissions: [], createdAt: "2026-01-01", details });
const sent: { method: string; url: string; body: Record<string, unknown> }[] = [];
let answer: (body: Record<string, unknown>) => Response;

beforeEach(() => {
  localStorage.setItem("token", "t");
  sent.length = 0;
  answer = (details) => Response.json({ ...row("u1", "Awa"), details });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method) { const body = JSON.parse(String(init.body)); sent.push({ method: init.method, url, body }); return answer(body); }
    if (url.endsWith("/users")) return Response.json([row("u1", "Awa"), row("u2", "Ben", { birthDate: "1990-07-14", address: "Av. Manono" })]);
    return Response.json({});
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });
const open = () => {
  render(<MemoryRouter><AuthContext.Provider value={{ user: me, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}><AdminPanel /></AuthContext.Provider></MemoryRouter>);
  return userEvent.setup();
};

test("the administrator adds a date of birth and other details from the list", async () => {
  const actor = open();
  await actor.click(await screen.findByRole("button", { name: "Ajouter les informations personnelles de Awa" }));
  const dialog = screen.getByRole("dialog", { name: "Informations personnelles de Awa" });
  const save = within(dialog).getByRole("button", { name: "Enregistrer" });
  fireEvent.change(within(dialog).getByLabelText("Date de naissance"), { target: { value: "2999-01-01" } });
  await actor.click(save);
  expect(within(dialog).getByLabelText("Date de naissance")).toHaveAccessibleDescription("Date de naissance incorrecte.");
  expect(sent).toHaveLength(0);

  fireEvent.change(within(dialog).getByLabelText("Date de naissance"), { target: { value: "1995-03-12" } });
  await actor.type(within(dialog).getByLabelText("Adresse"), " Av. Kasai 4 ");
  await actor.type(within(dialog).getByLabelText("Téléphone de cette personne"), "0812345678");
  await actor.dblClick(save);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(sent).toHaveLength(1);
  expect([sent[0].method, sent[0].url.slice(-17)]).toEqual(["PUT", "/users/u1/details"]);
  expect(sent[0].body).toEqual({ birthDate: "1995-03-12", address: "Av. Kasai 4", emergencyPhone: "+243812345678" });
  expect(screen.getByRole("button", { name: "Modifier les informations personnelles de Awa" })).toHaveTextContent("Naissance : 12 mars 1995");
});

test("a server refusal is shown and nothing typed is lost", async () => {
  const actor = open();
  await actor.click(await screen.findByRole("button", { name: "Modifier les informations personnelles de Ben" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByLabelText("Adresse")).toHaveValue("Av. Manono");
  answer = () => Response.json({ message: "Date de naissance invalide" }, { status: 400 });
  await actor.type(within(dialog).getByLabelText("Remarques"), "Permis B");
  await actor.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Date de naissance invalide");
  expect(within(dialog).getByLabelText("Remarques")).toHaveValue("Permis B");
});

test("an account can be created with its details, or without", async () => {
  const actor = open();
  await screen.findByText("Awa");
  answer = (body) => Response.json(row("u9", String(body.username), body.details as object), { status: 201 });
  const create = async (username: string, birthDate?: string) => {
    await actor.click(screen.getByRole("tab", { name: "Créer un compte" }));
    fireEvent.change(document.querySelector('input[type="email"]')!, { target: { value: `${username}@x.test` } });
    fireEvent.change(document.querySelector("#adminpanel-field-33777")!, { target: { value: username } });
    for (const field of document.querySelectorAll('input[type="password"]')) fireEvent.change(field, { target: { value: "girafe violette" } });
    if (birthDate) fireEvent.change(document.querySelector("#create-details-birthDate")!, { target: { value: birthDate } });
    fireEvent.submit(document.querySelector("form")!);
    await screen.findByText(username);
  };
  await create("Chloe", "2001-01-31");
  expect(sent[0].body.details).toEqual({ birthDate: "2001-01-31" });
  await create("Dan");
  expect("details" in sent[1].body).toBe(false);
});

test("ages and dates follow the shop's calendar", () => {
  expect(shopToday(new Date("2026-12-23T22:30:00Z"))).toBe("2026-12-24");
  expect(ageOn("1995-12-24", "2026-12-23")).toBe(30);
  expect(ageOn("1995-12-23", "2026-12-23")).toBe(31);
  expect(ageOn("2026-12-23", "2026-12-23")).toBeNull();
  expect(readDetails({ ...emptyDetails(), birthDate: "1995-01-01", hiredOn: "1994-01-01" }).errors).toEqual({ hiredOn: "userDetails.hiredOnInvalid" });
  expect(readDetails(emptyDetails())).toEqual({ details: {}, errors: null });
});
