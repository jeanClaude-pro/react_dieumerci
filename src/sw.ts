/// <reference lib="webworker" />
/**
 * Service worker (built by vite-plugin-pwa with the injectManifest strategy).
 *
 * Caching is unchanged from the previous generated worker:
 *   - the app shell and static assets are precached;
 *   - navigations fall back to /index.html, except /api paths;
 *   - API requests are network-only (never cached: financial and
 *     authentication data must never be answered from a cache);
 *   - images are cache-first (100 entries, 30 days).
 * Updates still wait for the user's "Mettre à jour" (SKIP_WAITING message).
 *
 * Added: Web Push display, notification clicks, and the app icon badge.
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst, NetworkOnly } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { applyBadgeSync, clearBadgeState, readBadgeRecord } from "./notifications/badgeState";
import { parsePushPayload, safeNotificationUrl } from "./notifications/logic";

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<string | { url: string; revision: string | null }> };

// ---------------------------------------------------------------- caching

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

registerRoute(new NavigationRoute(createHandlerBoundToURL("/index.html"), {
  denylist: [/^\/api(?:\/|$)/],
}));

const apiUrl = (import.meta.env.VITE_API_URL || "").trim();
registerRoute(
  ({ url }) => Boolean(apiUrl) && url.href.startsWith(apiUrl),
  new NetworkOnly(),
  "GET",
);

registerRoute(
  ({ request }) => request.destination === "image",
  new CacheFirst({
    cacheName: "images-cache",
    plugins: [new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 })],
  }),
);

self.addEventListener("message", (event) => {
  const data = event.data as { type?: string } | null;
  if (data?.type === "SKIP_WAITING") {
    void self.skipWaiting();
    return;
  }
  if (data?.type === "notifications:logout") {
    event.waitUntil((async () => {
      const shown = await self.registration.getNotifications();
      for (const notification of shown) notification.close();
      await clearBadgeState(self.navigator as unknown as Parameters<typeof clearBadgeState>[0]);
    })());
  }
});

// ----------------------------------------------------------- notifications

const badgeNavigator = () => self.navigator as unknown as Parameters<typeof applyBadgeSync>[0];

async function windowClients(): Promise<readonly WindowClient[]> {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true });
}

self.addEventListener("push", (event) => {
  let raw: unknown = null;
  try {
    raw = event.data ? event.data.json() : null;
  } catch {
    raw = null;
  }
  const payload = parsePushPayload(raw);
  if (!payload) return;

  event.waitUntil((async () => {
    // A push for an account that is no longer signed in on this device is
    // dropped (the server also stops sending once it learns about the logout).
    const record = await readBadgeRecord();
    if (record?.uid && record.uid !== payload.uid) return;

    // Badge from the authoritative server count, ignoring older revisions.
    await applyBadgeSync(badgeNavigator(), payload.uid, { rev: payload.rev, unread: payload.unread });

    const clients = await windowClients();
    for (const client of clients) {
      client.postMessage({ type: "notifications:sync", rev: payload.rev, unread: payload.unread });
    }

    await self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      // High priority alerts again; grouped categories replace silently.
      renotify: payload.renotify,
      icon: "/pwa-192x192.png",
      badge: "/pwa-192x192.png",
      lang: payload.lang,
      timestamp: payload.ts,
      data: { url: payload.url, id: payload.id },
    } as NotificationOptions & { renotify?: boolean; timestamp?: number });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = safeNotificationUrl((event.notification.data as { url?: unknown } | null)?.url);
  event.waitUntil((async () => {
    const clients = await windowClients();
    const target = clients.find((client) => new URL(client.url).origin === self.location.origin);
    if (target) {
      await target.focus().catch(() => undefined);
      // The app navigates itself (keeps its state, re-checks the session).
      target.postMessage({ type: "notifications:open", url });
      return;
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener("notificationclose", () => {
  // Dismissing a system notification does not mark it read: it stays unread
  // in the notification centre until the administrator opens it.
});

self.addEventListener("pushsubscriptionchange", (event) => {
  const change = event as Event & { oldSubscription?: PushSubscription | null; waitUntil: (p: Promise<unknown>) => void };
  const options = change.oldSubscription?.options;
  if (!options?.applicationServerKey) return;
  // Renew with the same key; the app registers the new endpoint with the
  // server on its next start (the worker has no session token).
  change.waitUntil(
    self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: options.applicationServerKey })
      .then(async () => {
        for (const client of await windowClients()) client.postMessage({ type: "notifications:resubscribed" });
      })
      .catch(() => undefined),
  );
});
