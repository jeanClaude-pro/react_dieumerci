/**
 * Live connection to GET /notifications/stream.
 *
 * - fetch() with the Authorization header (EventSource cannot send it, and the
 *   token must never be put in a URL);
 * - one connection per browser: tabs elect a leader with the Web Locks API
 *   and the leader shares events with the other tabs (BroadcastChannel);
 * - automatic reconnection with backoff; after repeated failures it falls back
 *   to low-frequency polling (paused while the app is hidden or offline);
 * - every (re)connection is followed by a reconciliation request, so events
 *   missed while disconnected are never lost.
 */
import { createSseParser, reconnectDelay } from "./logic";
import { NotificationApiError, openNotificationStream } from "./api";

export type StreamStatus = "connecting" | "live" | "polling" | "paused" | "stopped";

export interface StreamHandlers {
  onEvent: (event: string, data: unknown) => void;
  /** Re-read the authoritative state (after connecting, on resume, when polling). */
  reconcile: () => Promise<void>;
  onStatus: (status: StreamStatus) => void;
  /** The server refused or ended the stream for good (role lost, session ended). */
  onRevoked: (reason: string) => void;
}

const POLL_VISIBLE_MS = 60_000;
const FAILURES_BEFORE_POLLING = 3;
const CHANNEL = "dm-notifications";
const LOCK = "dm-notifications-stream";

export function createNotificationStream(handlers: StreamHandlers) {
  let stopped = false;
  let controller: AbortController | null = null;
  let lockController: AbortController | null = null;
  let retryTimer: number | null = null;
  let pollTimer: number | null = null;
  let failures = 0;
  let mode: "stream" | "poll" = "stream";
  // Only the tab holding the lock keeps a connection; the others listen.
  let leader = false;
  const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null;

  const setStatus = (status: StreamStatus) => { if (!stopped) handlers.onStatus(status); };
  const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
  const online = () => typeof navigator === "undefined" || navigator.onLine !== false;

  const deliver = (event: string, data: unknown, share: boolean) => {
    handlers.onEvent(event, data);
    if (share) channel?.postMessage({ event, data });
  };

  if (channel) {
    channel.onmessage = (message: MessageEvent) => {
      const value = message.data as { event?: string; data?: unknown } | null;
      if (value && typeof value.event === "string") handlers.onEvent(value.event, value.data);
    };
  }

  const clearTimers = () => {
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    if (pollTimer !== null) window.clearTimeout(pollTimer);
    retryTimer = null;
    pollTimer = null;
  };

  const schedulePoll = () => {
    if (stopped || mode !== "poll") return;
    if (pollTimer !== null) window.clearTimeout(pollTimer);
    if (!visible() || !online()) {
      setStatus("paused");
      return; // resumed by visibilitychange / online
    }
    setStatus("polling");
    pollTimer = window.setTimeout(async () => {
      pollTimer = null;
      await handlers.reconcile().catch(() => {});
      // Try the live connection again from time to time.
      if (mode === "poll" && failures >= FAILURES_BEFORE_POLLING) failures = FAILURES_BEFORE_POLLING - 1;
      void connectLoop();
    }, POLL_VISIBLE_MS);
  };

  async function readStream(response: Response) {
    const reader = response.body?.getReader();
    if (!reader) throw new Error("no body");
    const decoder = new TextDecoder();
    const parse = createSseParser((event, raw) => {
      let data: unknown = null;
      try { data = JSON.parse(raw); } catch { return; }
      if (event === "end") {
        const reason = (data as { reason?: string })?.reason || "ended";
        if (reason === "revoked" || reason === "role_changed" || reason === "deactivated" || reason === "deleted" || reason === "expired") {
          handlers.onRevoked(reason);
        }
        return;
      }
      deliver(event, data, true);
    });
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      parse(decoder.decode(value, { stream: true }));
    }
  }

  async function connectOnce(): Promise<void> {
    controller?.abort();
    controller = new AbortController();
    setStatus("connecting");
    const response = await openNotificationStream(controller.signal);
    if (response.status === 401 || response.status === 403) {
      handlers.onRevoked(response.status === 403 ? "forbidden" : "unauthorized");
      throw new NotificationApiError(response.status, null, "refused");
    }
    if (!response.ok) throw new Error(`stream ${response.status}`);
    failures = 0;
    mode = "stream";
    setStatus("live");
    void handlers.reconcile().catch(() => {});
    await readStream(response);
  }

  async function connectLoop(): Promise<void> {
    if (stopped) return;
    if (!visible() || !online()) {
      setStatus("paused");
      return;
    }
    try {
      await connectOnce();
    } catch (error) {
      if (stopped || (error instanceof DOMException && error.name === "AbortError")) return;
      if (error instanceof NotificationApiError && (error.status === 401 || error.status === 403)) return;
    }
    if (stopped) return;
    failures += 1;
    if (failures >= FAILURES_BEFORE_POLLING) {
      mode = "poll";
      schedulePoll();
      return;
    }
    retryTimer = window.setTimeout(() => { retryTimer = null; void connectLoop(); }, reconnectDelay(failures));
  }

  const onResume = () => {
    if (stopped) return;
    if (!visible() || !online()) {
      // Hidden or offline: drop the connection (battery, data) until resumed.
      controller?.abort();
      clearTimers();
      setStatus("paused");
      return;
    }
    void handlers.reconcile().catch(() => {});
    if (!leader) return;
    if (mode === "poll") schedulePoll();
    else if (!controller || controller.signal.aborted) void connectLoop();
  };

  function runAsLeader() {
    const locks = (typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined);
    if (!locks?.request) {
      leader = true;
      void connectLoop();
      return;
    }
    lockController = new AbortController();
    setStatus("connecting");
    locks.request(LOCK, { signal: lockController.signal }, () => new Promise<void>((resolve) => {
      if (stopped) return resolve();
      leader = true;
      void connectLoop();
      // Held until this tab stops; another tab then takes over.
      lockController?.signal.addEventListener("abort", () => resolve(), { once: true });
    })).catch(() => {});
    // Followers still reconcile on their own when they come back to the front.
  }

  return {
    start() {
      stopped = false;
      document.addEventListener("visibilitychange", onResume);
      window.addEventListener("online", onResume);
      window.addEventListener("offline", onResume);
      runAsLeader();
    },
    stop() {
      stopped = true;
      clearTimers();
      controller?.abort();
      lockController?.abort();
      channel?.close();
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("online", onResume);
      window.removeEventListener("offline", onResume);
      handlers.onStatus("stopped");
    },
  };
}
