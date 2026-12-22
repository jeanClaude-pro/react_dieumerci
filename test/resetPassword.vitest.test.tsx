import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../src/context/auth-context";
import AdminPanel from "../src/pages/admin/AdminPanel";
import type { User } from "../src/types/auth";

const me: User = { id: "a1", username: "Patron", email: "patron@shop.test", role: "admin" };
const NEW = "girafe violette sous la pluie";
const row = (id: string, username: string, role: string) => ({ _id: id, username, email: `${username.toLowerCase()}@shop.test`, role, isActive: true, permissions: ["/admin"], actionPermissions: [], createdAt: "2026-01-01" });
const sent: { url: string; body: unknown }[] = [];
let answer: () => Promise<Response>;

beforeEach(() => {
  localStorage.setItem("token", "t");
  sent.length = 0;
  answer = async () => Response.json({ success: true });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === "PUT") { sent.push({ url, body: JSON.parse(String(init.body)) }); return answer(); }
    if (url.endsWith("/users")) return Response.json([row("a1", "Patron", "admin"), row("u1", "Awa", "cashier_supervisor")]);
    if (url.endsWith("/auth/account")) return Response.json({ user: me, security: { passwordChangedAt: null } });
    return Response.json({});
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

const open = async () => {
  render(<MemoryRouter><AuthContext.Provider value={{ user: me, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}><AdminPanel /></AuthContext.Provider></MemoryRouter>);
  const actor = userEvent.setup();
  await actor.click(await screen.findByRole("button", { name: "Changer le mot de passe de Awa" }));
  const dialog = screen.getByRole("dialog", { name: "Nouveau mot de passe de Awa" });
  const box = (label: string) => within(dialog).getByLabelText(label);
  const fill = async (next = NEW, confirm = next, admin = "mon-secret") => {
    for (const [label, value] of [["Nouveau mot de passe", next], ["Confirmer le nouveau mot de passe", confirm], ["Votre mot de passe administrateur", admin]]) {
      await actor.clear(box(label));
      await actor.type(box(label), value);
    }
  };
  return { actor, dialog, box, fill, save: () => within(dialog).getByRole("button", { name: "Changer le mot de passe" }) };
};

test("the administrator changes a user's password from the list, once", async () => {
  let finish!: (response: Response) => void;
  answer = () => new Promise((resolve) => { finish = resolve; });
  const { actor, dialog, fill, save } = await open();
  expect(dialog).toHaveTextContent("Tous les appareils de Awa seront déconnectés");
  expect(save()).toBeDisabled();
  await fill(NEW, `${NEW}x`);
  expect(save()).toBeDisabled();
  await fill("Awa-violette-9");
  expect(save()).toBeEnabled(); // three letters are too short to count as the name; the server decides
  await fill();
  await actor.dblClick(save());
  expect(sent).toHaveLength(1);
  expect(sent[0].url).toMatch(/\/users\/u1\/password$/);
  expect(sent[0].body).toEqual({ newPassword: NEW, confirmPassword: NEW, adminPassword: "mon-secret" });
  await act(async () => finish(Response.json({ success: true })));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(JSON.stringify({ ...localStorage })).not.toContain(NEW);
});

test("a wrong administrator password is explained at its box; the rest is kept", async () => {
  answer = async () => Response.json({ code: "WRONG_ADMIN_PASSWORD", message: "Votre mot de passe administrateur est incorrect" }, { status: 422 });
  const { actor, dialog, box, fill, save } = await open();
  await fill();
  await actor.click(save());
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("administrateur est incorrect");
  expect(box("Votre mot de passe administrateur")).toHaveFocus();
  expect(box("Votre mot de passe administrateur")).toHaveValue("");
  expect(box("Nouveau mot de passe")).toHaveValue(NEW);
});

test("without an answer the result is presented as unknown", async () => {
  answer = () => Promise.reject(new TypeError("Failed to fetch"));
  const { actor, dialog, fill, save } = await open();
  await fill();
  await actor.click(save());
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("a peut-être été changé");
});

test("the administrator's own button opens their account, and no page can be granted for passwords", async () => {
  const { actor, dialog } = await open();
  await actor.click(within(dialog).getByRole("button", { name: "Annuler" }));
  await actor.click(screen.getByRole("button", { name: "Changer le mot de passe de Patron" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(await screen.findByLabelText("Mot de passe actuel")).toBeInTheDocument();
  await actor.click(screen.getByRole("tab", { name: /Permissions/ }));
  await actor.selectOptions(screen.getByRole("combobox"), "u1");
  expect(screen.queryByText(/Accès à « Mon compte »/)).not.toBeInTheDocument();
});
