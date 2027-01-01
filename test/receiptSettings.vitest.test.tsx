import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../src/i18n";
import { ReceiptScanButton } from "../src/components/receipts/ReceiptFinder";
import { AuthContext } from "../src/context/auth-context";
import Customers from "../src/pages/customers/Customers";
import ReceiptSettings from "../src/pages/admin/ReceiptSettings";
import { readShop } from "../src/printing/shop";
import type { User } from "../src/lib/sessionManager";

const festive = { enabled: true, start: "2026-11-10", end: "2027-01-15", title: "JOYEUX NOËL", subtitle: "", wishes: "Nos vœux", year: "2027", message: "Merci" };
const shop = { shopName: "ETS. DIEU MERCI", shopAddress: "Av Manono", shopNumber: "+243 1", shopRegistration: "RCCM", receiptFooter: "", festive };
const as = (role: string, page: React.ReactNode) => render(
  <AuthContext.Provider value={{ user: { id: "u", username: "U", email: "u@example.com", role } as User, token: "x", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}><MemoryRouter>{page}</MemoryRouter></AuthContext.Provider>);

beforeEach(async () => { await i18n.changeLanguage("fr"); vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:00Z") }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

test("the administrator chooses the last day; a day before the first one is refused", async () => {
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== "PUT") return Response.json(shop);
    sent.push(JSON.parse(String(init.body)));
    return Response.json(sent.at(-1));
  }));
  as("admin", <ReceiptSettings />);
  const end = await screen.findByLabelText(/Dernier jour/);
  const publish = screen.getByRole("button", { name: /Publier/ });
  expect(publish).toBeDisabled(); // nothing changed yet
  fireEvent.change(end, { target: { value: "2026-11-01" } });
  expect(publish).toBeDisabled();
  expect(screen.getByRole("alert")).toBeInTheDocument();
  fireEvent.change(end, { target: { value: "2027-01-05" } });
  fireEvent.click(publish);
  await waitFor(() => expect(sent).toEqual([{ ...shop, festive: { ...festive, end: "2027-01-05" } }]));
  await waitFor(() => expect(publish).toBeDisabled());
});

test("a line emptied by the administrator stays empty on the receipts", () => {
  expect(readShop({ ...shop, shopAddress: "" })).toMatchObject({ shopAddress: "", shopName: "ETS. DIEU MERCI" });
  expect(readShop({ shopName: "" }).shopName).toBe("ETS. DIEU MERCI");
});

test("only the administrator sees the receipt scan", () => {
  as("admin", <ReceiptScanButton />);
  fireEvent.click(screen.getByRole("button", { name: "Scanner un reçu" }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  cleanup();
  as("cashier", <ReceiptScanButton />);
  expect(screen.queryByRole("button")).toBeNull();
});

test("the customers page neither creates nor deletes a customer", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ customers: [{ _id: "c1", name: "Alice Mwamba", email: "", phone: "+243 99", totalPurchases: 1, totalSpent: 5 }], pagination: { page: 1, limit: 50, totalRecords: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false }, summary: { customers: 1, active: 1, purchases: 1, spent: 5, averageTicket: 5 } })));
  as("admin", <Customers />);
  expect((await screen.findAllByText("Alice Mwamba")).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: /Nouveau client|Ajouter|Supprimer/ })).toBeNull();
});
