import { beforeAll, beforeEach, expect, test, vi } from "vitest";

const routes = vi.hoisted(() => [] as Array<{ match: unknown; handler: unknown; method?: string }>);
const precached = vi.hoisted(() => ({ manifest: null as unknown }));

vi.mock("workbox-precaching", () => ({
  precacheAndRoute: (manifest: unknown) => { precached.manifest = manifest; },
  cleanupOutdatedCaches: () => {},
  createHandlerBoundToURL: (url: string) => ({ boundTo: url }),
}));
vi.mock("workbox-routing", () => ({
  registerRoute: (match: unknown, handler?: unknown, method?: string) => { routes.push({ match, handler, method }); },
  NavigationRoute: class { handler: unknown; options: unknown; constructor(handler: unknown, options: unknown) { this.handler = handler; this.options = options; } },
}));
vi.mock("workbox-strategies", () => ({
  NetworkOnly: class { kind = "NetworkOnly"; },
  CacheFirst: class { kind = "CacheFirst"; options: unknown; constructor(options: unknown) { this.options = options; } },
}));
vi.mock("workbox-expiration", () => ({ ExpirationPlugin: class { constructor(public options: unknown) {} } }));

const ID = "64b7f0c2a1b2c3d4e5f60718";
const UID = "64b7f0c2a1b2c3d4e5f60719";
const handlers = new Map<string, (event: unknown) => void>();
const showNotification = vi.fn(async () => {});
const shownNotifications: Array<{ close: () => void }> = [];
const setAppBadge = vi.fn(async () => {});
const clearAppBadge = vi.fn(async () => {});
const skipWaiting = vi.fn(async () => {});
const openWindow = vi.fn(async () => null);
const clientList: Array<{ url: string; focus: () => Promise<unknown>; postMessage: (message: unknown) => void }> = [];

async function dispatch(type: string, event: Record<string, unknown> = {}) {
  const pending: Promise<unknown>[] = [];
  handlers.get(type)!({ ...event, waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
  await Promise.all(pending);
}

const payload = (extra: Record<string, unknown> = {}) => ({
  v: 1, id: ID, uid: UID, type: "sale.edit_requested", category: "sales", priority: "high",
  title: "Demande de modification de vente", body: "Une nouvelle demande nécessite votre attention.",
  tag: `n-${ID}`, renotify: true, url: `/notifications?open=${ID}`, unread: 3, rev: 10, ts: 1, lang: "fr", ...extra,
});
const push = (data: unknown) => dispatch("push", { data: { json: () => (typeof data === "string" ? JSON.parse(data) : data) } });

beforeAll(async () => {
  const self = globalThis as unknown as Record<string, unknown>;
  vi.spyOn(globalThis, "addEventListener").mockImplementation(((type: string, handler: (event: unknown) => void) => {
    handlers.set(type, handler);
  }) as typeof addEventListener);
  self.__WB_MANIFEST = [{ url: "/index.html", revision: "1" }];
  self.skipWaiting = skipWaiting;
  self.registration = {
    showNotification,
    getNotifications: async () => shownNotifications,
    pushManager: { subscribe: vi.fn(async () => ({})) },
  };
  self.clients = { matchAll: async () => clientList, openWindow };
  Object.assign(navigator, { setAppBadge, clearAppBadge });
  await import("../src/sw");
});

beforeEach(async () => {
  showNotification.mockClear();
  setAppBadge.mockClear();
  clearAppBadge.mockClear();
  openWindow.mockClear();
  clientList.length = 0;
  await dispatch("message", { data: { type: "notifications:logout" } });
  clearAppBadge.mockClear();
});

test("existing caching rules are preserved: precache, SPA fallback outside /api, network-only API, cached images", () => {
  expect(precached.manifest).toEqual([{ url: "/index.html", revision: "1" }]);
  const navigation = routes.find((route) => (route.match as { options?: unknown }).options) as { match: { options: { denylist: RegExp[] }; handler: unknown } };
  expect(navigation.match.handler).toEqual({ boundTo: "/index.html" });
  expect(navigation.match.options.denylist[0].test("/api/sales")).toBe(true);
  const api = routes.find((route) => (route.handler as { kind?: string })?.kind === "NetworkOnly")!;
  expect(api.method).toBe("GET");
  expect((api.match as (input: { url: URL }) => boolean)({ url: new URL("https://api.test.invalid/api/notifications") })).toBe(true);
  expect((api.match as (input: { url: URL }) => boolean)({ url: new URL("https://cdn.example/x.js") })).toBe(false);
  expect(routes.some((route) => (route.handler as { kind?: string })?.kind === "CacheFirst")).toBe(true);
});

test("a push shows a private system notification and updates the icon badge from the server count", async () => {
  const client = { url: "https://app.test/sales", focus: vi.fn(async () => {}), postMessage: vi.fn() };
  clientList.push(client);
  await push(payload());
  expect(showNotification).toHaveBeenCalledWith("Demande de modification de vente", expect.objectContaining({
    body: "Une nouvelle demande nécessite votre attention.",
    tag: `n-${ID}`,
    renotify: true,
    lang: "fr",
    data: { url: `/notifications?open=${ID}`, id: ID },
  }));
  expect(setAppBadge).toHaveBeenCalledWith(3);
  expect(client.postMessage).toHaveBeenCalledWith({ type: "notifications:sync", rev: 10, unread: 3 });
});

test("duplicate and out-of-order pushes never corrupt the badge", async () => {
  await push(payload({ rev: 10, unread: 3 }));
  await push(payload({ rev: 10, unread: 3 }));
  await push(payload({ rev: 8, unread: 9 }));
  expect(setAppBadge.mock.calls).toEqual([[3]]);
  await push(payload({ rev: 11, unread: 0 }));
  expect(clearAppBadge).toHaveBeenCalledTimes(1);
});

test("malformed pushes and pushes for another signed-in account are not displayed", async () => {
  await push({ hello: "world" });
  await push(payload({ category: "security" }));
  expect(showNotification).not.toHaveBeenCalled();
  await push(payload());
  showNotification.mockClear();
  await push(payload({ uid: "64b7f0c2a1b2c3d4e5f60799", rev: 20 }));
  expect(showNotification).not.toHaveBeenCalled();
});

test("clicking a notification focuses the app and opens only safe in-app URLs", async () => {
  const client = { url: `${location.origin}/sales`, focus: vi.fn(async () => {}), postMessage: vi.fn() };
  clientList.push(client);
  const close = vi.fn();
  await dispatch("notificationclick", { notification: { close, data: { url: `/notifications?open=${ID}` } } });
  expect(close).toHaveBeenCalled();
  expect(client.focus).toHaveBeenCalled();
  expect(client.postMessage).toHaveBeenCalledWith({ type: "notifications:open", url: `/notifications?open=${ID}` });

  clientList.length = 0;
  await dispatch("notificationclick", { notification: { close, data: { url: "https://evil.example/phish" } } });
  expect(openWindow).toHaveBeenCalledWith("/notifications");
});

test("logout closes shown notifications and clears the badge; updates still wait for the user's consent", async () => {
  const shown = { close: vi.fn() };
  shownNotifications.push(shown);
  await dispatch("message", { data: { type: "notifications:logout" } });
  expect(shown.close).toHaveBeenCalled();
  expect(clearAppBadge).toHaveBeenCalled();
  expect(skipWaiting).not.toHaveBeenCalled();
  await dispatch("message", { data: { type: "SKIP_WAITING" } });
  expect(skipWaiting).toHaveBeenCalled();
});

test("without the Badging API the notification is still shown", async () => {
  const nav = navigator as unknown as Record<string, unknown>;
  const saved = nav.setAppBadge;
  delete nav.setAppBadge;
  await push(payload({ rev: 30 }));
  expect(showNotification).toHaveBeenCalled();
  nav.setAppBadge = saved;
});
