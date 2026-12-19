import { serverUrl } from "../utils/constants";

export type ConnectivityStatus =
  | "connected"
  | "offline"
  | "slow"
  | "unavailable"
  | "reconnecting";

export interface ConnectivitySnapshot {
  status: ConnectivityStatus;
  lastCheckedAt: number | null;
  latencyMs: number | null;
}

const HEALTH_URL = `${serverUrl}/health`;
const SLOW_REQUEST_MS = 4_000;
const HEALTH_TIMEOUT_MS = 8_000;
const SAFE_REQUEST_TIMEOUT_MS = 30_000;
const MUTATION_TIMEOUT_MS = 60_000;
const MAX_RETRY_MS = 60_000;

let snapshot: ConnectivitySnapshot = {
  status: "reconnecting",
  lastCheckedAt: null,
  latencyMs: null,
};
const listeners = new Set<() => void>();
let nativeFetch: typeof window.fetch | null = null;
let probePromise: Promise<boolean> | null = null;
let retryTimer: number | null = null;
let retryAttempt = 0;
let installed = false;

function publish(next: ConnectivitySnapshot) {
  if (
    snapshot.status === next.status &&
    snapshot.lastCheckedAt === next.lastCheckedAt &&
    snapshot.latencyMs === next.latencyMs
  ) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
  window.dispatchEvent(new CustomEvent("connectivitychange", { detail: next }));
}

function browserReportsOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function degradedStatus(): ConnectivityStatus {
  return browserReportsOffline() ? "offline" : "unavailable";
}

function clearRetry() {
  if (retryTimer !== null) window.clearTimeout(retryTimer);
  retryTimer = null;
}

function scheduleProbe() {
  if (retryTimer !== null) return;
  const exponential = Math.min(MAX_RETRY_MS, 1_000 * 2 ** retryAttempt);
  const jitter = Math.floor(Math.random() * Math.max(250, exponential * 0.25));
  retryAttempt += 1;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    void probeBackend();
  }, exponential + jitter);
}

export function getConnectivitySnapshot() {
  return snapshot;
}

export function subscribeConnectivity(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function probeBackend(): Promise<boolean> {
  if (probePromise) return probePromise;
  if (!nativeFetch) nativeFetch = window.fetch.bind(window);

  probePromise = (async () => {
    publish({ ...snapshot, status: "reconnecting" });
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    const started = performance.now();
    try {
      const response = await nativeFetch!(HEALTH_URL, {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      const latencyMs = Math.round(performance.now() - started);
      if (!response.ok) throw new Error(`Health check failed (${response.status})`);
      clearRetry();
      retryAttempt = 0;
      publish({
        status: latencyMs >= SLOW_REQUEST_MS ? "slow" : "connected",
        lastCheckedAt: Date.now(),
        latencyMs,
      });
      return true;
    } catch {
      publish({ status: degradedStatus(), lastCheckedAt: Date.now(), latencyMs: null });
      scheduleProbe();
      return false;
    } finally {
      window.clearTimeout(timeout);
      probePromise = null;
    }
  })();
  return probePromise;
}

function isApiRequest(input: RequestInfo | URL) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return url.startsWith(serverUrl);
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit) {
  return (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
}

function signalWithTimeout(callerSignal: AbortSignal | null | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const abort = () => controller.abort(callerSignal?.reason);
  if (callerSignal?.aborted) abort();
  else callerSignal?.addEventListener("abort", abort, { once: true });
  const timer = window.setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timer);
      callerSignal?.removeEventListener("abort", abort);
    },
  };
}

/**
 * Observes every API call, applies a finite timeout, and verifies recovery.
 * Business requests are deliberately never retried here: financial mutations
 * need an explicit idempotency key and user-visible reconciliation.
 */
export function installConnectivityManager() {
  if (installed) return;
  installed = true;
  nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!isApiRequest(input) || (typeof input === "string" && input === HEALTH_URL)) {
      return nativeFetch!(input, init);
    }
    const method = requestMethod(input, init);
    const timeoutMs = method === "GET" || method === "HEAD" ? SAFE_REQUEST_TIMEOUT_MS : MUTATION_TIMEOUT_MS;
    const combined = signalWithTimeout(init?.signal || (input instanceof Request ? input.signal : null), timeoutMs);
    const started = performance.now();
    try {
      const response = await nativeFetch!(input, { ...init, signal: combined.signal });
      const latencyMs = Math.round(performance.now() - started);
      if (response.status >= 500) {
        publish({ status: "unavailable", lastCheckedAt: Date.now(), latencyMs });
        scheduleProbe();
      } else {
        clearRetry();
        retryAttempt = 0;
        publish({
          status: latencyMs >= SLOW_REQUEST_MS ? "slow" : "connected",
          lastCheckedAt: Date.now(),
          latencyMs,
        });
      }
      return response;
    } catch (error) {
      publish({ status: degradedStatus(), lastCheckedAt: Date.now(), latencyMs: null });
      scheduleProbe();
      throw error;
    } finally {
      combined.cleanup();
    }
  };

  window.addEventListener("offline", () => {
    publish({ status: "offline", lastCheckedAt: Date.now(), latencyMs: null });
    scheduleProbe();
  });
  window.addEventListener("online", () => void probeBackend());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && snapshot.status !== "connected") void probeBackend();
  });
  void probeBackend();
}

