import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import EntryHistory from "../src/pages/EntryHistory";
import Home from "../src/pages/Home";
import SortieHistory from "../src/pages/SortieHistory";
import SalesHistory from "../src/pages/history/SalesHistory";
import { AuthContext } from "../src/context/auth-context";
import { setVerifiedUser } from "../src/lib/sessionManager";
import type { Role } from "../src/types/auth";

const none = { count: 0, amount: 0 };
let urls: URL[];
beforeEach(() => {
  localStorage.setItem("token", "t");
  urls = [];
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function show(role: Role, page: React.ReactNode, at = "/x") {
  const user = { id: "u1", username: "Test", email: "t@example.com", role };
  setVerifiedUser(user);
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    urls.push(url);
    if (url.pathname.endsWith("/permissions/me")) return Response.json({ isAdmin: role === "admin", canValidate: true, canEditAll: false, canDeleteAll: false, userId: "u1", userName: "Test" });
    return Response.json({ success: true, data: [], timeframe: { description: "" }, summary: { pending: none, validated: none, rejected: none, active: none, deleted: none }, filtersApplied: {}, pagination: { page: 1, limit: 50, totalRecords: 0, totalPages: 0 } });
  }));
  return render(
    <AuthContext.Provider value={{ user, token: "t", loading: false, setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter initialEntries={[at]}>{page}</MemoryRouter>
    </AuthContext.Provider>,
  );
}
const listCalls = () => urls.filter((url) => /\/(sales|entries|expenses|sales\/scan-stats)$/.test(url.pathname));
const hasPeriod = (url: URL) => ["from", "to", "date", "year", "month"].some((key) => url.searchParams.has(key));

const pages = [["sales", <SalesHistory key="s" />], ["entries", <EntryHistory key="e" />], ["expenses", <SortieHistory key="x" />]] as const;

test.each(pages)("%s history: a manager gets no calendar and asks for no period", async (_name, page) => {
  const { container } = show("manager", page);
  await waitFor(() => expect(listCalls().length).toBeGreaterThan(0));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(container.querySelector(".period-picker, input[type=date], input[type=month]")).toBeNull();
  expect(screen.getAllByText(/Aujourd'hui/).length).toBeGreaterThan(0);
  expect(listCalls().filter(hasPeriod)).toEqual([]);
});

test.each(pages)("%s history: the administrator keeps the calendar", async (_name, page) => {
  const { container } = show("admin", page);
  await waitFor(() => expect(container.querySelector(".period-picker")).not.toBeNull());
  await waitFor(() => expect(listCalls().some(hasPeriod)).toBe(true));
});

test("the root address opens the first module, or explains that there is none", async () => {
  const routes = <Routes><Route path="/" element={<Home />} /><Route path="/new-sale" element={<p>caisse</p>} /></Routes>;
  show("cashier_supervisor", routes, "/");
  expect(await screen.findByText("caisse")).toBeInTheDocument();
  cleanup();
  show("staff", routes, "/");
  expect(await screen.findByText("Aucun module attribué")).toBeInTheDocument();
});
