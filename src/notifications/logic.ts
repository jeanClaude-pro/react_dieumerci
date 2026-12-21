/**
 * Pure notification logic shared by the application and the service worker.
 * No DOM, no React, no network: everything here is unit tested with
 * `node --test` and imported unchanged by src/sw.ts.
 */

export const NOTIFICATION_CATEGORIES = ["sales", "finance", "debts", "inventory", "verification", "administration"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export const NOTIFICATION_PRIORITIES = ["high", "normal", "low"] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

/** Authoritative unread count, versioned by the server. */
export interface NotificationSync {
  rev: number;
  unread: number;
}

/**
 * A newer revision always wins; an older or equal one is ignored. Duplicate
 * or out-of-order messages (push, stream, polling, another tab) can therefore
 * never put an outdated count back on the bell or the app icon.
 */
export function isNewerSync(current: NotificationSync | null | undefined, incoming: unknown): incoming is NotificationSync {
  if (!incoming || typeof incoming !== "object") return false;
  const { rev, unread } = incoming as Partial<NotificationSync>;
  if (!Number.isSafeInteger(rev) || !Number.isSafeInteger(unread) || (rev as number) < 0 || (unread as number) < 0) return false;
  if (!current) return true;
  return (rev as number) > current.rev;
}

/** Bell label: exact up to 99, then "99+". */
export function formatBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 99 ? "99+" : String(Math.floor(count));
}

// Same rule as the server registry: an absolute path inside the app, at most
// one known query parameter holding a MongoDB id. Nothing else is followed.
const SAFE_ROUTE = /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?(?:\?[a-z]+=[a-f0-9]{24})?$/;

export function isSafeAppRoute(route: unknown): route is string {
  return typeof route === "string" && route.length <= 120 && SAFE_ROUTE.test(route);
}

const OPEN_URL = /^\/notifications\?open=[a-f0-9]{24}$/;

/** The only URLs a notification click may open (same origin, notification centre). */
export function safeNotificationUrl(url: unknown): string {
  return typeof url === "string" && OPEN_URL.test(url) ? url : "/notifications";
}

export interface PushPayload {
  v: 1;
  id: string;
  uid: string;
  type: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  title: string;
  body: string;
  tag: string;
  renotify: boolean;
  url: string;
  unread: number;
  rev: number;
  ts: number;
  lang: "fr" | "en";
}

const ID = /^[a-f0-9]{24}$/;

/** Validates a push message; anything unexpected is rejected (null). */
export function parsePushPayload(raw: unknown): PushPayload | null {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object") return null;
  const value = data as Record<string, unknown>;
  if (value.v !== 1 || typeof value.id !== "string" || !ID.test(value.id)) return null;
  if (typeof value.uid !== "string" || !ID.test(value.uid)) return null;
  if (typeof value.title !== "string" || typeof value.body !== "string") return null;
  if (!NOTIFICATION_CATEGORIES.includes(value.category as NotificationCategory)) return null;
  if (!NOTIFICATION_PRIORITIES.includes(value.priority as NotificationPriority)) return null;
  if (!Number.isSafeInteger(value.unread) || !Number.isSafeInteger(value.rev)) return null;
  return {
    v: 1,
    id: value.id,
    uid: value.uid,
    type: typeof value.type === "string" ? value.type.slice(0, 60) : "",
    category: value.category as NotificationCategory,
    priority: value.priority as NotificationPriority,
    title: value.title.slice(0, 120),
    body: value.body.slice(0, 240),
    tag: typeof value.tag === "string" && /^[a-z]-[a-z0-9]+$/i.test(value.tag) ? value.tag : `n-${value.id}`,
    renotify: value.renotify === true,
    url: safeNotificationUrl(value.url),
    unread: Math.max(0, value.unread as number),
    rev: Math.max(0, value.rev as number),
    ts: Number.isSafeInteger(value.ts) ? (value.ts as number) : Date.now(),
    lang: value.lang === "en" ? "en" : "fr",
  };
}

// ----------------------------------------------------------- date grouping

const BUSINESS_OFFSET_MS = 2 * 60 * 60 * 1000; // Africa/Lubumbashi, no DST
const DAY_MS = 24 * 60 * 60 * 1000;

export type DayGroup = "today" | "yesterday" | "thisWeek" | "older";
export const DAY_GROUPS: DayGroup[] = ["today", "yesterday", "thisWeek", "older"];

/** Business day number (days since epoch, Lubumbashi time). */
function businessDay(date: Date): number {
  return Math.floor((date.getTime() + BUSINESS_OFFSET_MS) / DAY_MS);
}

/** Aujourd'hui / Hier / Cette semaine (Monday-based) / Plus anciennes. */
export function dayGroupOf(value: string | Date, now: Date = new Date()): DayGroup {
  const date = value instanceof Date ? value : new Date(value);
  const today = businessDay(now);
  const day = businessDay(date);
  if (day >= today) return "today";
  if (day === today - 1) return "yesterday";
  // 1970-01-01 was a Thursday: (day + 3) % 7 → 0 = Monday.
  const weekStart = today - ((today + 3) % 7);
  return day >= weekStart ? "thisWeek" : "older";
}

export function groupByDay<T extends { createdAt: string }>(items: T[], now: Date = new Date()): Array<{ group: DayGroup; items: T[] }> {
  const buckets = new Map<DayGroup, T[]>();
  for (const item of items) {
    const group = dayGroupOf(item.createdAt, now);
    if (!buckets.has(group)) buckets.set(group, []);
    buckets.get(group)!.push(item);
  }
  return DAY_GROUPS.filter((group) => buckets.has(group)).map((group) => ({ group, items: buckets.get(group)! }));
}

/** "à l'instant", "il y a 5 min", "hier"… in the interface language. */
export function relativeTime(value: string | Date, locale: string, now: Date = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  const abs = Math.abs(seconds);
  if (abs < 45) return formatter.format(0, "second");
  if (abs < 3600) return formatter.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return formatter.format(Math.round(seconds / 3600), "hour");
  if (abs < 7 * 86400) return formatter.format(Math.round(seconds / 86400), "day");
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "Africa/Lubumbashi" }).format(date);
}

/** Merges a page of items into a list: newest first, no duplicates. */
export function mergeItems<T extends { id: string; createdAt: string }>(current: T[], incoming: T[]): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()].sort((a, b) => {
    const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    return diff !== 0 ? diff : b.id.localeCompare(a.id);
  });
}

/** Retry delay for the live connection: 2 s doubling to 60 s, ±20 % jitter. */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(60_000, 2_000 * 2 ** Math.max(0, attempt));
  return Math.round(base * (0.8 + random() * 0.4));
}

/** Splits a text/event-stream into { event, data } messages. */
export function createSseParser(onMessage: (event: string, data: string) => void) {
  let buffer = "";
  return (chunk: string) => {
    buffer += chunk.replace(/\r\n/g, "\n");
    let index;
    while ((index = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      let event = "message";
      const data: string[] = [];
      for (const line of block.split("\n")) {
        if (!line || line.startsWith(":")) continue;
        const colon = line.indexOf(":");
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
        if (field === "event") event = value;
        else if (field === "data") data.push(value);
      }
      if (data.length) onMessage(event, data.join("\n"));
    }
    if (buffer.length > 64_000) buffer = "";
  };
}
