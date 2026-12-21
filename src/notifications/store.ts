/**
 * In-memory notification state for the signed-in administrator.
 *
 * Nothing account-specific is persisted in the browser except the
 * { uid, rev, unread } badge record shared with the service worker; all of it
 * is wiped at logout. The unread count shown anywhere (bell, tab, app icon)
 * is always the latest server revision — never a local increment.
 */
import { useSyncExternalStore } from "react";
import { applyBadgeSync, clearBadgeState } from "./badgeState";
import { isNewerSync, mergeItems, type NotificationSync } from "./logic";
import * as api from "./api";
import { createNotificationStream, type StreamStatus } from "./stream";
import type { NotificationItem } from "./types";

const RECENT_LIMIT = 8;

export interface NotificationState {
  active: boolean;
  uid: string | null;
  sync: NotificationSync | null;
  recent: NotificationItem[];
  recentStatus: "idle" | "loading" | "ready" | "error";
  connection: StreamStatus | "idle";
  /** Raised when the server reports changes the open lists do not have yet. */
  listVersion: number;
  /** Raised by every incoming notification (for subtle animations). */
  arrivals: number;
}

const INITIAL: NotificationState = {
  active: false,
  uid: null,
  sync: null,
  recent: [],
  recentStatus: "idle",
  connection: "idle",
  listVersion: 0,
  arrivals: 0,
};

let state: NotificationState = INITIAL;
const listeners = new Set<() => void>();
let stream: ReturnType<typeof createNotificationStream> | null = null;
let recentController: AbortController | null = null;
let recentPromise: Promise<void> | null = null;
let generation = 0;
let revokedHandler: ((reason: string) => void) | null = null;
let arrivalHandler: ((item: NotificationItem) => void) | null = null;

function setState(patch: Partial<NotificationState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function getNotificationState(): NotificationState {
  return state;
}

export function subscribeNotifications(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNotificationState(): NotificationState {
  return useSyncExternalStore(subscribeNotifications, getNotificationState, getNotificationState);
}

function badgeNavigator() {
  return typeof navigator !== "undefined" ? (navigator as Navigator & Parameters<typeof applyBadgeSync>[0]) : undefined;
}

/** Applies a server count if it is newer than the one shown. */
export function applySync(incoming: unknown, { force = false, remote = false, allowEqual = false } = {}): boolean {
  if (!state.active || !state.uid) return false;
  if (!incoming || typeof incoming !== "object") return false;
  const { rev, unread } = incoming as NotificationSync;
  if (!Number.isSafeInteger(rev) || !Number.isSafeInteger(unread)) return false;
  // A mutation answer at the same revision is the server's word on our own
  // optimistic guess; anything older is ignored.
  const sameRevision = allowEqual && state.sync?.rev === rev;
  if (!force && !sameRevision && !isNewerSync(state.sync, incoming)) return false;
  setState({
    sync: { rev, unread },
    ...(remote ? { listVersion: state.listVersion + 1 } : {}),
  });
  void applyBadgeSync(badgeNavigator(), state.uid, { rev, unread }, { force: force || sameRevision });
  return true;
}

function applyIncoming(data: unknown) {
  const value = data as { item?: NotificationItem; rev?: number; unread?: number } | null;
  if (!value?.item?.id) return;
  const known = state.recent.some((item) => item.id === value.item!.id);
  setState({
    recent: mergeItems(state.recent, [value.item]).slice(0, RECENT_LIMIT),
    arrivals: known ? state.arrivals : state.arrivals + 1,
  });
  applySync({ rev: value.rev, unread: value.unread }, { remote: true });
  if (!known) arrivalHandler?.(value.item);
}

/** Re-reads the count (and the recent list if it was loaded). */
export async function reconcile(): Promise<void> {
  if (!state.active) return;
  const current = generation;
  const sync = await api.fetchUnreadCount();
  if (current !== generation) return;
  const changed = applySync(sync, { remote: true });
  if (changed && state.recentStatus !== "idle") await refreshRecent();
}

/** Loads the few latest notifications for the bell (deduplicated). */
export function refreshRecent(): Promise<void> {
  if (!state.active) return Promise.resolve();
  if (recentPromise) return recentPromise;
  recentController?.abort();
  recentController = new AbortController();
  const signal = recentController.signal;
  const current = generation;
  if (state.recentStatus !== "ready") setState({ recentStatus: "loading" });
  recentPromise = api.fetchNotifications({ limit: RECENT_LIMIT }, signal)
    .then((page) => {
      if (current !== generation) return;
      setState({ recent: page.items, recentStatus: "ready" });
      applySync({ rev: page.rev, unread: page.unread });
    })
    .catch((error: unknown) => {
      if (current !== generation || (error instanceof DOMException && error.name === "AbortError")) return;
      setState({ recentStatus: "error" });
      if (error instanceof api.NotificationApiError && error.status === 403) revokedHandler?.("forbidden");
    })
    .finally(() => { recentPromise = null; });
  return recentPromise;
}

export function startNotifications(
  uid: string,
  options: { onRevoked?: (reason: string) => void; onArrival?: (item: NotificationItem) => void } = {},
) {
  if (state.active && state.uid === uid) return;
  stopNotifications({ keepBadge: true });
  generation += 1;
  revokedHandler = options.onRevoked ?? null;
  arrivalHandler = options.onArrival ?? null;
  setState({ ...INITIAL, active: true, uid });
  const current = generation;
  void api.fetchUnreadCount()
    .then((sync) => { if (current === generation) applySync(sync, { force: true }); })
    .catch((error: unknown) => {
      if (error instanceof api.NotificationApiError && error.status === 403) revokedHandler?.("forbidden");
    });
  stream = createNotificationStream({
    onEvent(event, data) {
      if (current !== generation) return;
      if (event === "notification") applyIncoming(data);
      else if (event === "sync") applySync(data, { remote: true });
    },
    reconcile: () => (current === generation ? reconcile() : Promise.resolve()),
    onStatus(status) { if (current === generation) setState({ connection: status }); },
    onRevoked(reason) { if (current === generation) revokedHandler?.(reason); },
  });
  stream.start();
}

/** Ends everything account-specific in memory (and the icon badge). */
export function stopNotifications({ keepBadge = false } = {}) {
  generation += 1;
  stream?.stop();
  stream = null;
  recentController?.abort();
  recentController = null;
  recentPromise = null;
  revokedHandler = null;
  arrivalHandler = null;
  const wasActive = state.active;
  state = INITIAL;
  for (const listener of listeners) listener();
  if (!keepBadge && wasActive) void clearBadgeState(badgeNavigator());
}

// ----------------------------------------------------------------- mutations

type Snapshot = Pick<NotificationState, "recent" | "sync">;

function optimistic(patch: (current: NotificationState) => Partial<NotificationState>): Snapshot {
  const snapshot = { recent: state.recent, sync: state.sync };
  setState(patch(state));
  return snapshot;
}

function rollback(snapshot: Snapshot) {
  // Only if nothing newer arrived from the server meanwhile.
  if (state.sync?.rev === snapshot.sync?.rev) setState(snapshot);
}

function withUnread(delta: number): Partial<NotificationState> {
  return state.sync ? { sync: { rev: state.sync.rev, unread: Math.max(0, state.sync.unread + delta) } } : {};
}

export async function markRead(id: string) {
  const target = state.recent.find((item) => item.id === id);
  const snapshot = optimistic((current) => ({
    recent: current.recent.map((item) => (item.id === id ? { ...item, read: true } : item)),
    ...(target && !target.read ? withUnread(-1) : {}),
  }));
  try {
    const result = await api.markNotificationRead(id);
    applySync(result, { allowEqual: true });
    return result;
  } catch (error) {
    rollback(snapshot);
    throw error;
  }
}

export async function markUnread(id: string) {
  const target = state.recent.find((item) => item.id === id);
  const snapshot = optimistic((current) => ({
    recent: current.recent.map((item) => (item.id === id ? { ...item, read: false } : item)),
    ...(target?.read ? withUnread(1) : {}),
  }));
  try {
    const result = await api.markNotificationUnread(id);
    applySync(result, { allowEqual: true });
    return result;
  } catch (error) {
    rollback(snapshot);
    throw error;
  }
}

export async function markAllRead() {
  const snapshot = optimistic((current) => ({
    recent: current.recent.map((item) => ({ ...item, read: true })),
    ...(current.sync ? { sync: { rev: current.sync.rev, unread: 0 } } : {}),
  }));
  try {
    const result = await api.markAllNotificationsRead();
    applySync(result, { allowEqual: true });
    return result;
  } catch (error) {
    rollback(snapshot);
    throw error;
  }
}

export async function removeNotification(id: string) {
  const target = state.recent.find((item) => item.id === id);
  const snapshot = optimistic((current) => ({
    recent: current.recent.filter((item) => item.id !== id),
    ...(target && !target.read ? withUnread(-1) : {}),
  }));
  try {
    const result = await api.deleteNotification(id);
    applySync(result, { allowEqual: true });
    return result;
  } catch (error) {
    rollback(snapshot);
    throw error;
  }
}

export async function clearRead() {
  const snapshot = optimistic((current) => ({ recent: current.recent.filter((item) => !item.read) }));
  try {
    const result = await api.clearReadNotifications();
    applySync(result, { allowEqual: true });
    return result;
  } catch (error) {
    rollback(snapshot);
    throw error;
  }
}

/** Updates the bell's copy of an item after a change made elsewhere (page). */
export function patchRecent(item: NotificationItem) {
  if (!state.recent.some((entry) => entry.id === item.id)) return;
  setState({ recent: state.recent.map((entry) => (entry.id === item.id ? item : entry)) });
}

export function forgetRecent(ids: string[]) {
  setState({ recent: state.recent.filter((entry) => !ids.includes(entry.id)) });
}
