import { serverUrl } from "../utils/constants";
import { AUTH_TOKEN_KEY } from "./sessionManager";
import { IDLE_LIMIT_MS, idleTimeLeft } from "./idleSession";

/**
 * Tells the server that the app is really used: it ends by itself a session
 * left five minutes without use (jean-server/utils/sessionActivity.js).
 * At most one report every 20 seconds, and the last use is always reported.
 */
export const REPORT_EVERY_MS = 20_000;
const RETRY_MS = 5_000;

let sentAt = -Infinity;
let timer: number | null = null;

async function send(keepalive = false): Promise<void> {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  let token: string | null = null;
  try { token = localStorage.getItem(AUTH_TOKEN_KEY); } catch { /* no session without storage */ }
  const idleMs = IDLE_LIMIT_MS - idleTimeLeft();
  if (!token || idleMs >= IDLE_LIMIT_MS) return;
  sentAt = Date.now();
  let answered = false;
  try {
    // A refusal (session already ended) is handled by authFetchInterceptor.
    const response = await fetch(`${serverUrl}/auth/activity`, {
      method: "POST",
      keepalive,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ idleMs: Math.max(0, idleMs) }),
    });
    answered = response.status < 500 && response.status !== 429;
  } catch { /* no connection */ }
  if (!answered && !keepalive && timer === null) timer = window.setTimeout(() => void send(), RETRY_MS);
}

/** Called at every use; cheap. */
export function reportUse(): void {
  if (timer !== null) return;
  const wait = sentAt + REPORT_EVERY_MS - Date.now();
  // A clock set back must not hold the reports.
  if (wait <= 0 || wait > REPORT_EVERY_MS) void send();
  else timer = window.setTimeout(() => void send(), wait);
}

/** The page is being hidden or closed: a use not reported yet leaves now. */
export function flushUse(): void {
  if (timer !== null) void send(true);
}

/** The session is over: nothing more to report. */
export function stopReports(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  sentAt = -Infinity;
}
