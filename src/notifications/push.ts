/**
 * Device (Web Push) notifications: feature detection, permission, subscription
 * and clean-up. Permission is only ever requested from an explicit click on
 * "Activer les notifications" — never on page load.
 */
import * as api from "./api";

const OPT_OUT_KEY = "notifications.push.optOut";
const PROMPT_DISMISSED_KEY = "notifications.push.promptDismissedAt";
const PROMPT_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

export type PushAvailability =
  | "supported"
  | "unsupported" // no service worker / Push API / Notification API
  | "insecure" // not HTTPS (localhost excepted)
  | "ios-install-required"; // iPhone/iPad: only from the app installed on the home screen

export type PushState = "enabled" | "disabled" | "denied" | "server-disabled" | "unavailable";

function hasWindow() {
  return typeof window !== "undefined" && typeof navigator !== "undefined";
}

export function isIosDevice(): boolean {
  if (!hasWindow()) return false;
  const ua = navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
}

export function isStandaloneApp(): boolean {
  if (!hasWindow()) return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || Boolean(window.matchMedia?.("(display-mode: standalone)").matches);
}

export function pushAvailability(): PushAvailability {
  if (!hasWindow()) return "unsupported";
  if (!window.isSecureContext) return "insecure";
  const apis = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (isIosDevice() && !isStandaloneApp()) return "ios-install-required";
  return apis ? "supported" : "unsupported";
}

export function notificationPermission(): NotificationPermission | "unsupported" {
  return hasWindow() && "Notification" in window ? Notification.permission : "unsupported";
}

export function badgeSupported(): boolean {
  return hasWindow() && "setAppBadge" in navigator;
}

const readFlag = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const writeFlag = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* preference only */
  }
};

export function isPushOptedOut(): boolean {
  return readFlag(OPT_OUT_KEY) === "1";
}

/** The invitation card stays hidden for 30 days after "Plus tard". */
export function isPromptSnoozed(now = Date.now()): boolean {
  const at = Number(readFlag(PROMPT_DISMISSED_KEY));
  return Number.isFinite(at) && at > 0 && now - at < PROMPT_SNOOZE_MS;
}

export function snoozePrompt(now = Date.now()) {
  writeFlag(PROMPT_DISMISSED_KEY, String(now));
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((byte, index) => byte === key[index]);
}

async function registration(timeoutMs = 4000): Promise<ServiceWorkerRegistration | null> {
  if (!hasWindow() || !("serviceWorker" in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  if (existing?.active) return existing;
  return Promise.race([
    navigator.serviceWorker.ready.catch(() => null),
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

/** Short device description for the settings list (no fingerprinting). */
export function deviceLabel(): string {
  if (!hasWindow()) return "";
  const ua = navigator.userAgent || "";
  const os = /Android/.test(ua) ? "Android" : isIosDevice() ? "iOS" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return [browser, os].filter(Boolean).join(" · ").slice(0, 80);
}

async function subscribeDevice(lang: string): Promise<PushState> {
  const key = await api.fetchPushKey();
  if (!key.enabled || !key.publicKey) return "server-disabled";
  const reg = await registration();
  if (!reg) return "unavailable";
  const applicationServerKey = base64UrlToBytes(key.publicKey);
  let subscription = await reg.pushManager.getSubscription();
  if (subscription && !sameKey(subscription, applicationServerKey)) {
    // Server keys were rotated: the old subscription can never be used.
    await subscription.unsubscribe().catch(() => false);
    subscription = null;
  }
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  }
  await api.registerPushDevice(subscription.toJSON(), lang, deviceLabel());
  return "enabled";
}

/** Called from the "Activer les notifications" button only. */
export async function enablePush(lang: string): Promise<PushState> {
  if (pushAvailability() !== "supported") return "unavailable";
  let permission = Notification.permission;
  if (permission === "default") permission = await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "disabled";
  writeFlag(OPT_OUT_KEY, null);
  return subscribeDevice(lang);
}

/** "Désactiver sur cet appareil". */
export async function disablePush(): Promise<PushState> {
  writeFlag(OPT_OUT_KEY, "1");
  const reg = await registration(1500);
  const subscription = await reg?.pushManager.getSubscription().catch(() => null);
  if (subscription) {
    await api.unregisterPushDevice(subscription.endpoint).catch(() => undefined);
    await subscription.unsubscribe().catch(() => false);
  }
  return "disabled";
}

/** Current state on this device, without prompting. */
export async function currentPushState(): Promise<PushState> {
  if (pushAvailability() !== "supported") return "unavailable";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted" || isPushOptedOut()) return "disabled";
  const reg = await registration(1500);
  const subscription = await reg?.pushManager.getSubscription().catch(() => null);
  return subscription ? "enabled" : "disabled";
}

/**
 * At start-up (and after a language change): if this device already allowed
 * notifications, make sure its subscription exists and is bound to the
 * current session and language. Never prompts.
 */
export async function reconcilePush(lang: string): Promise<PushState> {
  if (pushAvailability() !== "supported") return "unavailable";
  if (Notification.permission !== "granted" || isPushOptedOut()) return currentPushState();
  try {
    return await subscribeDevice(lang);
  } catch {
    return "disabled";
  }
}

/**
 * Logout on this device: the server forgets the device (when the session is
 * still valid) and the browser subscription itself is removed, so nothing
 * confidential reaches the next person using this device.
 */
export async function teardownPush(token: string | null): Promise<void> {
  const reg = await registration(1500).catch(() => null);
  const subscription = await reg?.pushManager.getSubscription().catch(() => null);
  if (!subscription) return;
  if (token) await api.unregisterPushDevice(subscription.endpoint, token).catch(() => undefined);
  await subscription.unsubscribe().catch(() => false);
}
