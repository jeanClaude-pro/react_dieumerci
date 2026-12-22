import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MyAccount from "../src/account/MyAccount";
import { AuthContext } from "../src/context/auth-context";
import type { User } from "../src/types/auth";

const user: User = { id: "u1", username: "Superviseur", email: "sup@shop.test", role: "cashier_supervisor", permissions: ["/admin"] };
const OLD = "ancien-mot-de-passe";
const NEW = "girafe violette sous la pluie";
const fetchMock = vi.fn();
const clearAuth = vi.fn();
const assign = vi.fn();
let changeAnswer: () => Promise<Response>;

beforeEach(() => {
  localStorage.setItem("token", "session-token");
  fetchMock.mockReset().mockImplementation((url: string) => String(url).endsWith("/auth/account")
    ? Promise.resolve(Response.json({ user, security: { passwordChangedAt: null } }))
    : changeAnswer());
  changeAnswer = async () => Response.json({ success: true });
  clearAuth.mockReset();
  assign.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", { ...window.location, assign });
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

async function open() {
  render(<AuthContext.Provider value={{ user, token: "t", loading: false, setAuth: vi.fn(), clearAuth, logout: vi.fn() }}><MyAccount /></AuthContext.Provider>);
  await screen.findByText("Jamais modifié");
  const actor = userEvent.setup();
  const fill = async (current = OLD, next = NEW, confirm = next) => {
    for (const [label, value] of [["Mot de passe actuel", current], ["Nouveau mot de passe", next], ["Confirmer le nouveau mot de passe", confirm]]) {
      const box = screen.getByLabelText(label);
      await actor.clear(box);
      await actor.type(box, value);
    }
  };
  return { actor, fill, save: () => screen.getByRole("button", { name: "Enregistrer le nouveau mot de passe" }) };
}
const changes = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/auth/change-password"));

test("shows only one's own profile, read-only, with empty password-manager friendly boxes", async () => {
  await open();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Mon compte");
  expect(screen.getByText("Superviseur caisse")).toBeInTheDocument();
  expect(screen.getByLabelText("Mot de passe actuel")).toHaveAttribute("autocomplete", "current-password");
  for (const label of ["Nouveau mot de passe", "Confirmer le nouveau mot de passe"]) {
    expect(screen.getByLabelText(label)).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText(label)).toHaveValue("");
  }
  expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/api/auth/account"]);
});

test("the button opens only when every rule is met", async () => {
  const { fill, save } = await open();
  expect(save()).toBeDisabled();
  await fill(OLD, "court");
  expect(save()).toBeDisabled();
  await fill(OLD, NEW, `${NEW}x`);
  expect(save()).toBeDisabled();
  expect(screen.getByText("Les deux mots de passe ne correspondent pas.")).toBeInTheDocument();
  await fill();
  expect(save()).toBeEnabled();
  expect(screen.getByText("excellente")).toBeInTheDocument();
});

test("a password can be shown and hidden, box by box", async () => {
  const { actor } = await open();
  const box = screen.getByLabelText("Nouveau mot de passe");
  await actor.click(screen.getByRole("button", { name: /Afficher le mot de passe — Nouveau mot de passe/ }));
  expect(box).toHaveAttribute("type", "text");
  expect(screen.getByLabelText("Mot de passe actuel")).toHaveAttribute("type", "password");
});

test("success signs out and leads to the login page; a double click sends once", async () => {
  let answer!: (response: Response) => void;
  changeAnswer = () => new Promise((resolve) => { answer = resolve; });
  const { actor, fill, save } = await open();
  await fill();
  await actor.dblClick(save());
  expect(changes()).toHaveLength(1);
  expect(JSON.parse(changes()[0][1].body)).toEqual({ currentPassword: OLD, newPassword: NEW, confirmPassword: NEW });
  expect(changes()[0][1].cache).toBe("no-store");
  await act(async () => answer(Response.json({ success: true })));
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/login?reason=password-changed"));
  expect(clearAuth).toHaveBeenCalled();
  expect(JSON.stringify({ ...localStorage })).not.toContain(NEW);
});

test("a wrong current password is explained at its box and nothing else is lost", async () => {
  changeAnswer = async () => Response.json({ code: "WRONG_CURRENT_PASSWORD", message: "Le mot de passe actuel est incorrect" }, { status: 422 });
  const { actor, fill, save } = await open();
  await fill();
  await actor.click(save());
  expect(await screen.findByRole("alert")).toHaveTextContent("Le mot de passe actuel est incorrect");
  expect(screen.getByLabelText("Mot de passe actuel")).toHaveFocus();
  expect(screen.getByLabelText("Nouveau mot de passe")).toHaveValue(NEW);
  expect(assign).not.toHaveBeenCalled();
});

test("without an answer the result is presented as unknown, not as a failure", async () => {
  changeAnswer = () => Promise.reject(new TypeError("Failed to fetch"));
  const { actor, fill, save } = await open();
  await fill();
  await actor.click(save());
  expect(await screen.findByRole("alert")).toHaveTextContent("a peut-être été modifié");
});
