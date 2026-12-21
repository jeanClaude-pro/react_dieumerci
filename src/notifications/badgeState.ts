/**
 * Tiny IndexedDB record shared by the page and the service worker:
 *   { uid, rev, unread }
 * The service worker cannot read localStorage, and both sides must agree on
 * the latest server revision so a late push never overwrites a newer count.
 * Works with `self` (worker) and `window` alike; failures are harmless (the
 * badge is a convenience, the in-app counter stays authoritative).
 */
import { isNewerSync, type NotificationSync } from "./logic.ts";

const DB_NAME = "dm-notifications";
const STORE = "kv";
const KEY = "badge";

export interface BadgeRecord extends NotificationSync {
  uid: string | null;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest | null): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request ? (request.result as T) : null); };
      tx.onerror = () => { db.close(); resolve(null); };
      tx.onabort = () => { db.close(); resolve(null); };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

// Used only where IndexedDB is unavailable (private modes, tests): the
// ordering guarantee then holds for the lifetime of this page or worker.
let memoryRecord: BadgeRecord | null = null;

export async function readBadgeRecord(): Promise<BadgeRecord | null> {
  if (typeof indexedDB === "undefined") return memoryRecord;
  const value = await withStore<BadgeRecord | undefined>("readonly", (store) => store.get(KEY));
  return value && typeof value === "object" ? value : null;
}

export async function writeBadgeRecord(record: BadgeRecord | null): Promise<void> {
  if (typeof indexedDB === "undefined") {
    memoryRecord = record ? { ...record } : null;
    return;
  }
  await withStore<unknown>("readwrite", (store) => (record ? store.put(record, KEY) : store.delete(KEY)));
}

type BadgeNavigator = { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

/** Shows `unread` on the installed app icon where the platform supports it. */
export async function paintBadge(nav: BadgeNavigator | undefined, unread: number): Promise<boolean> {
  try {
    if (!nav) return false;
    if (unread > 0 && typeof nav.setAppBadge === "function") {
      await nav.setAppBadge(unread);
      return true;
    }
    if (unread <= 0 && typeof nav.clearAppBadge === "function") {
      await nav.clearAppBadge();
      return true;
    }
  } catch {
    /* unsupported or not installed: the in-app counter remains */
  }
  return false;
}

/**
 * Applies a server count to the stored record and the icon, only if it is
 * newer than what is already stored for the same account (`force`: a fresh
 * answer fetched at start-up, which resets the record). Returns whether it
 * was applied.
 */
export async function applyBadgeSync(
  nav: BadgeNavigator | undefined,
  uid: string,
  sync: NotificationSync,
  { force = false }: { force?: boolean } = {},
): Promise<boolean> {
  const current = await readBadgeRecord();
  const sameAccount = current?.uid === uid;
  if (!force && sameAccount && !isNewerSync(current, sync)) return false;
  await writeBadgeRecord({ uid, rev: sync.rev, unread: sync.unread });
  await paintBadge(nav, sync.unread);
  return true;
}

/** Logout / role change: no count stays on the icon. */
export async function clearBadgeState(nav: BadgeNavigator | undefined): Promise<void> {
  await writeBadgeRecord(null);
  await paintBadge(nav, 0);
}
