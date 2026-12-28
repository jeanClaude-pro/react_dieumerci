import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import NewSale from "../src/pages/NewSale";
import Sortie from "../src/pages/Sortie";
import { AuthContext } from "../src/context/auth-context";
import type { ModuleAccess, Role } from "../src/types/auth";

let post: () => Promise<Response>;
const keys: (string | null)[] = [];
beforeEach(() => {
  localStorage.setItem("token", "t");
  keys.length = 0;
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === "POST") { keys.push(new Headers(init.headers).get("X-Idempotency-Key")); return post(); }
    if (url.includes("/products")) return Response.json({ products: [{ _id: "p1", name: "Savon", stock: 10, price: 5, status: "active" }] });
    if (url.includes("/exchange-rates")) return Response.json({ rate: 2850 });
    if (url.includes("/creditors")) return Response.json([]);
    return Response.json({});
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });
const show = (page: React.ReactNode, role: Role, access?: ModuleAccess[]) => render(
  <AuthContext.Provider value={{ user: { id: "u", username: "x", email: "x@x.t", role, access }, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}><MemoryRouter>{page}</MemoryRouter></AuthContext.Provider>);

test.each<[Role, string[] | null, boolean]>([
  ["admin", null, true], ["manager", null, true], ["inventory_manager", null, true], ["cashier_supervisor", null, true], ["staff", ["sell"], false], ["staff", ["sell", "price"], true], ["manager", ["sell"], false],
])("%s %j types a price: %s", async (role, actions, allowed) => {
  show(<NewSale />, role, actions ? [{ module: "/", actions }] : undefined);
  const price = await screen.findByLabelText(/Prix/, { selector: "#pos-price" }) as HTMLInputElement;
  expect(price.readOnly).toBe(!allowed);
  fireEvent.change(price, { target: { value: "7.5" } });
  expect(price.value).toBe(allowed ? "7.5" : "");
});

test("an expense sent again after a lost connection keeps its key; the next one has its own", async () => {
  const { container } = show(<Sortie />, "cashier_supervisor");
  const fill = () => { for (const [name, value] of Object.entries({ reason: "Transport", recipientName: "Kasongo", recipientPhone: "099", amount: "40" })) fireEvent.change(container.querySelector(`[name="${name}"]`)!, { target: { value } }); };
  const send = () => fireEvent.submit(container.querySelector("form")!);
  await waitFor(() => expect(screen.getByRole("button", { name: /Enregistrer|Soumettre/ })).toBeInTheDocument());
  fill();
  post = async () => { throw new TypeError("Failed to fetch"); };
  send(); send(); // the second press of a double click is ignored
  await screen.findByRole("alert");
  expect(keys).toHaveLength(1);
  post = async () => Response.json({ _id: "e" }, { status: 200 });
  send();
  await waitFor(() => expect(container.querySelector<HTMLInputElement>('[name="reason"]')!.value).toBe(""));
  expect(keys[1]).toBe(keys[0]);
  expect(keys[0]).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  fill(); send();
  await waitFor(() => expect(keys).toHaveLength(3));
  expect(keys[2]).not.toBe(keys[0]);
});

test("New sale never shows a stock figure to anybody else than an administrator", async () => {
  const answer = (product: object) => vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.includes("/products") ? [{ _id: "p1", name: "Savon", price: 5, status: "active", ...product }] : url.includes("/exchange-rates") ? { rate: 2850 } : {})));
  const choose = async (role: Role) => {
    show(<NewSale />, role);
    const search = await screen.findByPlaceholderText(/Nom ou référence/);
    await waitFor(() => expect(search).toBeEnabled());
    fireEvent.change(search, { target: { value: "Sav" } });
    fireEvent.click(await screen.findByText("Savon"));
  };
  answer({ availability: "in" });
  for (const role of ["manager", "inventory_manager", "cashier_supervisor"] as Role[]) {
    await choose(role);
    expect(document.body).toHaveTextContent("En stock");
    expect(document.body).not.toHaveTextContent(/Stock :|Stock disponible|restant|undefined|NaN/);
    cleanup();
  }
  answer({ stock: 7654 });
  await choose("admin");
  expect(document.body).toHaveTextContent("7654");
});
