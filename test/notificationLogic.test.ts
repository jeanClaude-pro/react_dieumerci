import test from "node:test";
import assert from "node:assert/strict";
import {
  createSseParser,
  dayGroupOf,
  formatBadgeCount,
  groupByDay,
  isNewerSync,
  isSafeAppRoute,
  mergeItems,
  parsePushPayload,
  reconnectDelay,
  relativeTime,
  safeNotificationUrl,
} from "../src/notifications/logic.ts";
import { applyBadgeSync, clearBadgeState, readBadgeRecord } from "../src/notifications/badgeState.ts";

const ID = "64b7f0c2a1b2c3d4e5f60718";
const UID = "64b7f0c2a1b2c3d4e5f60719";

test("only a newer server revision replaces the unread count", () => {
  assert.equal(isNewerSync(null, { rev: 1, unread: 3 }), true);
  assert.equal(isNewerSync({ rev: 5, unread: 2 }, { rev: 6, unread: 9 }), true);
  assert.equal(isNewerSync({ rev: 5, unread: 2 }, { rev: 5, unread: 9 }), false, "duplicate");
  assert.equal(isNewerSync({ rev: 5, unread: 2 }, { rev: 4, unread: 0 }), false, "out of order");
  for (const bad of [null, {}, { rev: -1, unread: 0 }, { rev: 1.5, unread: 1 }, { rev: 1, unread: "3" }]) {
    assert.equal(isNewerSync(null, bad), false);
  }
});

test("the bell shows exact counts up to 99, then 99+", () => {
  assert.equal(formatBadgeCount(0), "");
  assert.equal(formatBadgeCount(1), "1");
  assert.equal(formatBadgeCount(99), "99");
  assert.equal(formatBadgeCount(100), "99+");
  assert.equal(formatBadgeCount(-3), "");
});

test("only same-origin notification-centre URLs and known app routes are followed", () => {
  assert.equal(safeNotificationUrl(`/notifications?open=${ID}`), `/notifications?open=${ID}`);
  for (const url of ["https://evil.example/", "//evil.example", "javascript:alert(1)", `/notifications?open=${ID}&x=1`, "/admin", null]) {
    assert.equal(safeNotificationUrl(url), "/notifications");
  }
  assert.equal(isSafeAppRoute(`/admin/sale-edit-approvals?sale=${ID}`), true);
  assert.equal(isSafeAppRoute("/rate"), true);
  assert.equal(isSafeAppRoute("//evil.example"), false);
  assert.equal(isSafeAppRoute("/sales?sale=<script>"), false);
  assert.equal(isSafeAppRoute("https://evil.example/sales"), false);
});

test("push payloads are validated field by field", () => {
  const valid = {
    v: 1, id: ID, uid: UID, type: "sale.edit_requested", category: "sales", priority: "high",
    title: "Demande de modification de vente", body: "Une nouvelle demande nécessite votre attention.",
    tag: `n-${ID}`, renotify: true, url: `/notifications?open=${ID}`, unread: 3, rev: 12, ts: 1, lang: "fr",
  };
  const parsed = parsePushPayload(JSON.stringify(valid));
  assert.equal(parsed?.unread, 3);
  assert.equal(parsed?.lang, "fr");
  assert.equal(parsePushPayload({ ...valid, url: "https://evil.example" })?.url, "/notifications");
  assert.equal(parsePushPayload({ ...valid, tag: "<b>" })?.tag, `n-${ID}`);
  for (const bad of ["not json", null, { ...valid, v: 2 }, { ...valid, id: "x" }, { ...valid, category: "security" },
    { ...valid, priority: "urgent" }, { ...valid, rev: "1" }]) {
    assert.equal(parsePushPayload(bad), null);
  }
});

test("dates are grouped by Lubumbashi business day: today, yesterday, this week, older", () => {
  // Thursday 2026-12-17 10:00 in Lubumbashi (08:00 UTC).
  const now = new Date("2026-12-17T08:00:00Z");
  assert.equal(dayGroupOf("2026-12-17T07:00:00Z", now), "today");
  assert.equal(dayGroupOf("2026-12-16T22:30:00Z", now), "today", "00:30 local is already today");
  assert.equal(dayGroupOf("2026-12-16T21:30:00Z", now), "yesterday");
  assert.equal(dayGroupOf("2026-12-14T09:00:00Z", now), "thisWeek", "Monday");
  assert.equal(dayGroupOf("2026-12-13T09:00:00Z", now), "older", "Sunday before");
  const groups = groupByDay([
    { createdAt: "2026-12-01T09:00:00Z" }, { createdAt: "2026-12-17T07:00:00Z" }, { createdAt: "2026-12-16T09:00:00Z" },
  ], now);
  assert.deepEqual(groups.map((group) => group.group), ["today", "yesterday", "older"]);
});

test("relative times follow the interface language", () => {
  const now = new Date("2026-12-17T08:00:00Z");
  assert.match(relativeTime("2026-12-17T07:55:00Z", "fr-FR", now), /5\s+min/u);
  assert.match(relativeTime("2026-12-17T05:00:00Z", "en-GB", now), /3\s+(hr|hours)/u);
});

test("merging pages keeps newest first and never duplicates an item", () => {
  const a = { id: "a", createdAt: "2026-12-17T08:00:00Z" };
  const b = { id: "b", createdAt: "2026-12-17T09:00:00Z" };
  const c = { id: "c", createdAt: "2026-12-17T08:00:00Z" };
  assert.deepEqual(mergeItems([a, b], [b, c]).map((item) => item.id), ["b", "c", "a"]);
});

test("the live connection backs off from 2 s to at most 60 s", () => {
  assert.equal(reconnectDelay(0, () => 0.5), 2000);
  assert.equal(reconnectDelay(1, () => 0.5), 4000);
  assert.equal(reconnectDelay(10, () => 0.5), 60000);
  assert.ok(reconnectDelay(10, () => 1) <= 72000);
});

test("the event-stream parser handles split chunks, comments and multi-line data", () => {
  const seen: Array<[string, string]> = [];
  const feed = createSseParser((event, data) => seen.push([event, data]));
  feed(": ping\n\nretry: 5000\n\nevent: sync\ndata: {\"rev\":1,");
  feed("\"unread\":2}\n\nevent: notification\r\ndata: a\r\ndata: b\r\n\r\n");
  assert.deepEqual(seen, [["sync", "{\"rev\":1,\"unread\":2}"], ["notification", "a\nb"]]);
});

test("the app icon badge never goes back to an older count and is cleared at logout", async () => {
  const calls: Array<number | "clear"> = [];
  const nav = {
    setAppBadge: async (count?: number) => { calls.push(count ?? 0); },
    clearAppBadge: async () => { calls.push("clear"); },
  };
  await clearBadgeState(nav);
  calls.length = 0;
  assert.equal(await applyBadgeSync(nav, UID, { rev: 3, unread: 4 }), true);
  assert.equal(await applyBadgeSync(nav, UID, { rev: 3, unread: 4 }), false, "duplicate push");
  assert.equal(await applyBadgeSync(nav, UID, { rev: 2, unread: 9 }), false, "late push");
  assert.equal(await applyBadgeSync(nav, UID, { rev: 5, unread: 0 }), true);
  assert.deepEqual(calls, [4, "clear"]);
  assert.equal(await applyBadgeSync(nav, UID, { rev: 1, unread: 2 }, { force: true }), true, "fresh start-up answer");
  await clearBadgeState(nav);
  assert.equal(await readBadgeRecord(), null);
  assert.equal(calls.at(-1), "clear");
  // A platform without the Badging API: nothing breaks.
  assert.equal(await applyBadgeSync({}, UID, { rev: 9, unread: 1 }), true);
});
