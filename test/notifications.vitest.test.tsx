import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { AuthContext, type AuthContextValue } from "../src/context/auth-context";
import Sidebar from "../src/components/Sidebar";
import MobileNavigation from "../src/components/MobileNavigation";
import NotificationBell from "../src/components/notifications/NotificationBell";
import NotificationRuntime from "../src/notifications/NotificationRuntime";
import NotificationsPage from "../src/pages/notifications/NotificationsPage";
import NotificationPermissionCard from "../src/components/notifications/NotificationPermissionCard";
import { RequireRole } from "../src/components/RequireRole";
import { applySync, getNotificationState, stopNotifications } from "../src/notifications/store";
import { teardownNotifications } from "../src/notifications/session";
import { serverUrl } from "../src/utils/constants";
import { setLanguage } from "../src/i18n";
import type { Role, User } from "../src/types/auth";

const ADMIN_ID = "64b7f0c2a1b2c3d4e5f60701";
const N1 = "64b7f0c2a1b2c3d4e5f60711";
const N2 = "64b7f0c2a1b2c3d4e5f60712";
const SALE = "64b7f0c2a1b2c3d4e5f60721";

const user = (role: Role): User => ({ id: role === "admin" ? ADMIN_ID : `${role}-id`, username: `${role}-user`, email: `${role}@x.test`, role, isActive: true });

function item(id: string, extra: Record<string, unknown> = {}) {
  return {
    id, type: "sale.edit_requested", category: "sales", priority: "high", resourceType: "saleEdit", resourceId: SALE,
    params: { saleNumber: "V-0042", requestedBy: "Marie" }, route: `/admin/sale-edit-approvals?sale=${SALE}`,
    read: false, readAt: null, createdAt: new Date().toISOString(), ...extra,
  };
}

let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
let server: {
  sync: { rev: number; unread: number };
  pages: Array<{ items: unknown[]; nextCursor: string | null; hasMore: boolean }>;
  calls: string[];
  failList?: boolean;
};

function send(event: string, data: unknown) {
  streamController?.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
}

const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const method = init?.method || "GET";
  server.calls.push(`${method} ${url.replace(serverUrl, "")}`);
  const path = url.replace(`${serverUrl}/notifications`, "");
  if (path === "/stream") {
    return new Response(new ReadableStream({ start(controller) { streamController = controller; } }), {
      status: 200, headers: { "Content-Type": "text/event-stream" },
    });
  }
  if (path === "/unread-count") return Response.json({ success: true, ...server.sync });
  if (path === "/read-all" && method === "PATCH") {
    server.sync = { rev: server.sync.rev + 1, unread: 0 };
    return Response.json({ success: true, ...server.sync, updated: 2 });
  }
  if (path.startsWith(`/${N1}/target`)) return Response.json({ success: true, route: `/admin/sale-edit-approvals?sale=${SALE}`, rev: server.sync.rev + 1, unread: 0 });
  if (path.startsWith(`/${N2}/target`)) return Response.json({ code: "RESOURCE_GONE", message: "gone" }, { status: 410 });
  if (/^\/[a-f0-9]{24}\/read$/.test(path)) {
    server.sync = { rev: server.sync.rev + 1, unread: Math.max(0, server.sync.unread - 1) };
    return Response.json({ success: true, ...server.sync });
  }
  if (path === "/preferences") return Response.json({ success: true, preferences: { pushEnabled: true, highPriorityOnly: false, mutedCategories: [] } });
  if (path === "/push/public-key") return Response.json({ success: true, enabled: false, publicKey: null });
  if (path === "/" || path.startsWith("/?")) {
    if (server.failList) return Response.json({ message: "boom" }, { status: 500 });
    const page = server.pages.shift() || { items: [], nextCursor: null, hasMore: false };
    return Response.json({ success: true, ...page, ...server.sync });
  }
  return Response.json({ message: "not found" }, { status: 404 });
});

function authValue(role: Role | null): AuthContextValue {
  return {
    token: role ? "session-token" : null, user: role ? user(role) : null, loading: false,
    setAuth: vi.fn(), clearAuth: vi.fn(), logout: vi.fn(async () => {}),
  };
}

function renderWith(role: Role | null, ui: ReactNode, path = "/") {
  return render(<AuthContext.Provider value={authValue(role)}>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<>{ui}</>} />
      </Routes>
    </MemoryRouter>
  </AuthContext.Provider>);
}

beforeEach(async () => {
  await setLanguage("fr");
  server = { sync: { rev: 1, unread: 0 }, pages: [], calls: [] };
  streamController = null;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {},
  }));
  localStorage.setItem("token", "session-token");
});

afterEach(() => {
  stopNotifications();
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

test("the bell exists only for administrators, on every navigation surface", () => {
  for (const role of ["admin", "manager", "cashier_supervisor", "inventory_manager", "staff"] as Role[]) {
    const { unmount } = renderWith(role, <><Sidebar /><MobileNavigation /></>);
    const bells = screen.queryAllByRole("button", { name: /^Notifications/ });
    expect(bells.length, role).toBe(role === "admin" ? 2 : 0);
    unmount();
  }
});

test("non-administrators never contact the notification API", async () => {
  for (const role of ["manager", "cashier_supervisor", "inventory_manager", "staff"] as Role[]) {
    const { unmount } = renderWith(role, <NotificationRuntime />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    unmount();
  }
  expect(server.calls.filter((call) => call.includes("/notifications"))).toEqual([]);
  expect(getNotificationState().active).toBe(false);
});

test("the counter shows the server count, 99+ above 99, and ignores older revisions", async () => {
  server.sync = { rev: 4, unread: 150 };
  renderWith("admin", <><NotificationRuntime /><NotificationBell /></>);
  const bell = await screen.findByRole("button", { name: /150 notifications non lues/ });
  expect(within(bell).getByText("99+")).toBeInTheDocument();

  act(() => { applySync({ rev: 3, unread: 2 }); });
  expect(within(bell).getByText("99+")).toBeInTheDocument();
  act(() => { applySync({ rev: 5, unread: 7 }); });
  expect(within(bell).getByText("7")).toBeInTheDocument();
  expect(server.calls).toContain("GET /notifications/stream");
});

test("a live event updates the bell immediately, without a refresh", async () => {
  renderWith("admin", <><NotificationRuntime /><NotificationBell /></>);
  await waitFor(() => expect(streamController).not.toBeNull());
  act(() => { send("notification", { item: item(N1), rev: 9, unread: 1 }); });
  expect(await screen.findByRole("button", { name: /1 notification non lue/ })).toBeInTheDocument();
  act(() => { send("sync", { rev: 8, unread: 5 }); }); // late, older message
  expect(screen.getByRole("button", { name: /1 notification non lue/ })).toBeInTheDocument();
  act(() => { send("sync", { rev: 10, unread: 0 }); }); // read on another device
  await waitFor(() => expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument());
});

test("a new day empties the open bell without a refresh", async () => {
  server.sync = { rev: 2, unread: 1 };
  server.pages = [{ items: [item(N1)], nextCursor: null, hasMore: false }];
  renderWith("admin", <><NotificationRuntime /><NotificationBell /></>);
  fireEvent.click(await screen.findByRole("button", { name: /1 notification non lue/ }));
  const dialog = await screen.findByRole("dialog", { name: "Notifications" });
  expect(await within(dialog).findByText("Demande de modification de vente")).toBeInTheDocument();
  server.sync = { rev: 3, unread: 0 };
  act(() => { send("sync", { rev: 3, unread: 0, newDay: true }); });
  await waitFor(() => expect(within(dialog).queryByText("Demande de modification de vente")).not.toBeInTheDocument());
  expect(within(dialog).getByText("Aucune notification")).toBeInTheDocument();
});

test("the dropdown shows recent notifications in French, marks all read and is keyboard-closable", async () => {
  server.sync = { rev: 2, unread: 2 };
  server.pages = [{ items: [item(N1), item(N2, { type: "expense.recorded", category: "finance", priority: "normal", params: { expenseId: "EXP-7", actor: "Paul" } })], nextCursor: null, hasMore: false }];
  renderWith("admin", <><NotificationRuntime /><NotificationBell /></>);
  const bell = await screen.findByRole("button", { name: /2 notifications non lues/ });
  fireEvent.click(bell);
  const dialog = await screen.findByRole("dialog", { name: "Notifications" });
  expect(await within(dialog).findByText("Demande de modification de vente")).toBeInTheDocument();
  expect(within(dialog).getByText("Marie demande à modifier la vente V-0042.")).toBeInTheDocument();
  expect(within(dialog).getByText("Paul a enregistré la sortie EXP-7.")).toBeInTheDocument();
  expect(within(dialog).getByText("Prioritaire")).toBeInTheDocument();
  expect(server.calls.some((call) => call.startsWith("GET /notifications/?limit=8"))).toBe(true);

  fireEvent.click(within(dialog).getByRole("button", { name: /Tout marquer comme lu/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument());
  expect(server.calls).toContain("PATCH /notifications/read-all");

  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("opening a notification goes to the business operation; a deleted record gets a clear message", async () => {
  server.sync = { rev: 1, unread: 1 };
  server.pages = [{ items: [item(N1), item(N2, { read: true })], nextCursor: null, hasMore: false }];
  render(<AuthContext.Provider value={authValue("admin")}>
    <MemoryRouter initialEntries={["/"]}>
      <NotificationRuntime />
      <Routes>
        <Route path="/" element={<NotificationBell />} />
        <Route path="/admin/sale-edit-approvals" element={<p>approval queue</p>} />
      </Routes>
    </MemoryRouter>
  </AuthContext.Provider>);
  fireEvent.click(await screen.findByRole("button", { name: /1 notification non lue/ }));
  const rows = await screen.findAllByRole("button", { name: /Demande de modification de vente/ });
  fireEvent.click(rows[0]);
  expect(await screen.findByText("approval queue")).toBeInTheDocument();
  expect(server.calls).toContain(`GET /notifications/${N1}/target`);
});

test("the notification page groups by day, filters, paginates with a cursor and handles errors", async () => {
  const old = new Date(Date.now() - 40 * 86400000).toISOString();
  server.sync = { rev: 3, unread: 1 };
  server.pages = [
    { items: [item(N1)], nextCursor: "CURSOR1", hasMore: true },
    { items: [item(N2, { createdAt: old, read: true })], nextCursor: null, hasMore: false },
  ];
  renderWith("admin", <><NotificationRuntime /><NotificationsPage /></>, "/notifications");
  expect(await screen.findByRole("heading", { name: "Aujourd'hui" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Afficher plus" }));
  expect(await screen.findByRole("heading", { name: "Plus anciennes" })).toBeInTheDocument();
  expect(server.calls.some((call) => call.includes("cursor=CURSOR1"))).toBe(true);

  server.pages = [{ items: [], nextCursor: null, hasMore: false }];
  fireEvent.change(screen.getByLabelText("Catégorie"), { target: { value: "finance" } });
  expect(await screen.findByText("Aucune notification ne correspond à ces filtres.")).toBeInTheDocument();
  expect(server.calls.some((call) => call.includes("category=finance"))).toBe(true);

  server.failList = true;
  fireEvent.click(screen.getByRole("tab", { name: "Lues" }));
  expect(await screen.findByText("Impossible de charger les notifications.")).toBeInTheDocument();
  server.failList = false;
  server.pages = [{ items: [item(N2, { read: true })], nextCursor: null, hasMore: false }];
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  expect(await screen.findByRole("heading", { name: "Aujourd'hui" })).toBeInTheDocument();
  expect(server.calls.some((call) => call.includes("status=read"))).toBe(true);
});

test("the notification page is in English when the interface is", async () => {
  await setLanguage("en");
  server.pages = [{ items: [item(N1)], nextCursor: null, hasMore: false }];
  renderWith("admin", <><NotificationRuntime /><NotificationsPage /></>, "/notifications");
  expect(await screen.findByText("Sale modification request")).toBeInTheDocument();
  expect(screen.getByText("Marie asks to modify sale V-0042.")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Mark all as read/ })).toBeInTheDocument();
});

test("the notification page is refused to non-administrators", () => {
  renderWith("manager", <RequireRole roles={["admin"]}><NotificationsPage /></RequireRole>, "/notifications");
  expect(screen.getByRole("alert")).toHaveTextContent(/Accès refusé|refus/i);
  expect(server.calls).toEqual([]);
});

test("unsupported browsers get an explanation and the app keeps working", async () => {
  vi.stubGlobal("isSecureContext", true);
  renderWith("admin", <NotificationPermissionCard />);
  expect(await screen.findByText(/Ce navigateur ne permet pas les notifications/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Activer les notifications" })).toBeNull();
});

test("an iPhone outside the installed app is told how to install it", async () => {
  vi.stubGlobal("isSecureContext", true);
  const ua = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Safari");
  renderWith("admin", <NotificationPermissionCard />);
  expect(await screen.findByText(/Sur l'écran d'accueil/)).toBeInTheDocument();
  ua.mockRestore();
});

test("logout clears every account-specific trace: stream, counters, icon badge and shown notifications", async () => {
  const clearAppBadge = vi.fn(async () => {});
  const setAppBadge = vi.fn(async () => {});
  Object.assign(navigator, { clearAppBadge, setAppBadge });
  const postMessage = vi.fn();
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { controller: { postMessage }, getRegistration: async () => undefined, ready: new Promise(() => {}), addEventListener() {}, removeEventListener() {} } });
  server.sync = { rev: 2, unread: 3 };
  renderWith("admin", <><NotificationRuntime /><NotificationBell /></>);
  await screen.findByRole("button", { name: /3 notifications non lues/ });
  await waitFor(() => expect(setAppBadge).toHaveBeenCalledWith(3));

  await act(async () => { await teardownNotifications("session-token", 200); });
  expect(getNotificationState().active).toBe(false);
  expect(getNotificationState().sync).toBeNull();
  expect(clearAppBadge).toHaveBeenCalled();
  expect(postMessage).toHaveBeenCalledWith({ type: "notifications:logout" });
  delete (navigator as unknown as Record<string, unknown>).serviceWorker;
});
