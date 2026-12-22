import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../src/context/auth-context";
import LoginPage from "../src/pages/login/page";
import PhoneDialog from "../src/phone/PhoneDialog";

const calls: { url: string; method?: string; body: unknown }[] = [];
let answer: () => Response;
beforeEach(() => {
  calls.length = 0;
  answer = () => Response.json({ token: "t", user: { id: "1", username: "Awa", email: "a@x.t", role: "staff" } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => { calls.push({ url, method: init.method, body: JSON.parse(String(init.body)) }); return answer(); }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

const openLogin = () => {
  const setAuth = vi.fn();
  render(<MemoryRouter><AuthContext.Provider value={{ user: null, token: null, loading: false, setAuth, clearAuth: vi.fn(), logout: vi.fn() }}><LoginPage /></AuthContext.Provider></MemoryRouter>);
  return { actor: userEvent.setup(), setAuth };
};

test("signing in by phone: country searched, number typed the local way", async () => {
  const { actor, setAuth } = openLogin();
  await actor.click(screen.getByRole("radio", { name: "Téléphone" }));
  expect(screen.queryByLabelText("Adresse e-mail")).not.toBeInTheDocument();
  await actor.click(screen.getByRole("button", { name: /RD Congo, \+243/ }));
  const picker = screen.getByRole("dialog", { name: "Choisir le pays" });
  await actor.type(within(picker).getByRole("searchbox"), "zambi");
  await actor.click(await within(picker).findByRole("button", { name: /Zambie/ }));
  await actor.type(screen.getByLabelText(/Numéro de téléphone/), "097 123 4567");
  await actor.type(screen.getByLabelText("Mot de passe"), "secret-long");
  await actor.click(screen.getByRole("button", { name: "Se connecter" }));
  await waitFor(() => expect(setAuth).toHaveBeenCalled());
  expect(calls[0].body).toEqual({ phone: "+260971234567", password: "secret-long" });
  expect(localStorage.getItem("login.country")).toBe("ZM");
  expect(JSON.stringify({ ...localStorage })).not.toContain("971234567");
});

test("an incomplete number is explained and not sent; a pasted one chooses its country", async () => {
  const { actor } = openLogin();
  await actor.click(screen.getByRole("radio", { name: "Téléphone" }));
  const number = screen.getByLabelText(/Numéro de téléphone/);
  await actor.type(number, "0812");
  await actor.type(screen.getByLabelText("Mot de passe"), "x");
  await actor.click(screen.getByRole("button", { name: "Se connecter" }));
  expect(number).toHaveAccessibleDescription(/Numéro incomplet/);
  expect(calls).toHaveLength(0);
  await actor.clear(number);
  await actor.click(number);
  await actor.paste("+250 788 123 456");
  expect(screen.getByRole("button", { name: /Rwanda, \+250/ })).toBeInTheDocument();
  expect(number).toHaveValue("788123456");
});

test("e-mail sign-in is unchanged", async () => {
  const { actor } = openLogin();
  await actor.type(screen.getByLabelText("Adresse e-mail"), "a@x.t");
  await actor.type(screen.getByLabelText("Mot de passe"), "secret");
  await actor.click(screen.getByRole("button", { name: "Se connecter" }));
  await waitFor(() => expect(calls[0].body).toEqual({ email: "a@x.t", password: "secret" }));
});

test("an administrator adds a number to an existing account; a refusal stays visible", async () => {
  const onSaved = vi.fn();
  render(<PhoneDialog user={{ _id: "u1", username: "Awa" }} onClose={vi.fn()} onSaved={onSaved} />);
  const actor = userEvent.setup();
  await actor.type(screen.getByLabelText(/Numéro de téléphone \*/), "0812345678");
  answer = () => Response.json({ message: "Ce numéro de téléphone est déjà utilisé" }, { status: 409 });
  await actor.click(screen.getByRole("button", { name: "Enregistrer" }));
  expect(await screen.findByText("Ce numéro de téléphone est déjà utilisé")).toBeInTheDocument();
  expect(onSaved).not.toHaveBeenCalled();
  answer = () => Response.json({});
  await actor.click(screen.getByRole("button", { name: "Enregistrer" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith("+243812345678"));
  expect(calls[1]).toMatchObject({ method: "PUT", body: { phone: "+243812345678" } });
  expect(calls[1].url).toMatch(/\/users\/u1\/phone$/);
});
