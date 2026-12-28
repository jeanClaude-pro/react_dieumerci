import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../src/context/auth-context";
import AdminPanel from "../src/pages/admin/AdminPanel";
import type { User } from "../src/types/auth";

const me: User = { id: "a1", username: "Patron", email: "patron@shop.test", role: "admin" };
const row = (id: string, username: string, role: string, extra = {}) => ({ _id: id, username, email: `${username.toLowerCase()}@shop.test`, role, isActive: true, permissions: [], actionPermissions: [], createdAt: "2026-01-01", ...extra });
const sent: { url: string; body: unknown }[] = [];
let answer: () => Response;
beforeEach(() => {
  localStorage.setItem("token", "t");
  sent.length = 0;
  answer = () => Response.json(row("u1", "Awa", "inventory_manager"));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === "PUT") { sent.push({ url, body: JSON.parse(String(init.body)) }); return answer(); }
    if (url.endsWith("/users")) return Response.json([row("a1", "Patron", "admin"), row("u1", "Awa", "staff", { permissions: ["/entry"] })]);
    return Response.json({});
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

const open = async () => {
  render(<MemoryRouter><AuthContext.Provider value={{ user: me, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}><AdminPanel /></AuthContext.Provider></MemoryRouter>);
  const actor = userEvent.setup();
  await actor.click(await screen.findByRole("button", { name: "Rôle : Personnel — modifier" }));
  return { actor, dialog: screen.getByRole("dialog", { name: "Changer le rôle" }) };
};

test("another role is chosen, explained, confirmed, then shown", async () => {
  const { actor, dialog } = await open();
  const save = within(dialog).getByRole("button", { name: "Enregistrer le rôle" });
  expect(save).toBeDisabled();
  await actor.click(within(dialog).getByRole("radio", { name: /Administrateur/ }));
  expect(dialog).toHaveTextContent("pourra tout voir et tout modifier");
  await actor.click(within(dialog).getByRole("radio", { name: /Responsable stock/ }));
  expect(dialog).toHaveTextContent("Awa sera déconnecté(e)");
  expect(dialog).toHaveTextContent("remplacées par celles du nouveau rôle");
  expect(sent).toHaveLength(0); // choosing changes nothing
  await actor.dblClick(save);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(sent).toEqual([{ url: expect.stringMatching(/\/users\/u1\/role$/), body: { role: "inventory_manager" } }]);
  expect(await screen.findByRole("button", { name: "Rôle : Responsable stock — modifier" })).toBeInTheDocument();
});

test("a refusal stays in the dialog and changes nothing on screen", async () => {
  answer = () => Response.json({ message: "Action non autorisée sur ce compte" }, { status: 403 });
  const { actor, dialog } = await open();
  await actor.click(within(dialog).getByRole("radio", { name: /Gestionnaire/ }));
  await actor.click(within(dialog).getByRole("button", { name: "Enregistrer le rôle" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Action non autorisée");
  await actor.click(within(dialog).getByRole("button", { name: "Annuler" }));
  expect(screen.getByRole("button", { name: "Rôle : Personnel — modifier" })).toBeInTheDocument();
});

test("nobody changes their own role", async () => {
  await open();
  expect(screen.queryByRole("button", { name: /Rôle : Administrateur/, hidden: true })).not.toBeInTheDocument();
});
