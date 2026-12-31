/**
 * Automatic logout after a time without use. The last use is a time shared by
 * the tabs of this browser, so an app left closed or a phone left asleep is
 * logged out when it is opened again, before anything is shown.
 */
export const IDLE_LIMIT_MS = 5 * 60 * 1000;
/** The warning is shown for this long before the logout: at 4 min 30. */
export const IDLE_WARNING_MS = 30 * 1000;

const LAST_USE_KEY = "session.lastUse";
const WRITE_EVERY_MS = 2000;
/** Dispatched for a use no key or touch reveals: a receipt read by the camera. */
export const APP_USED_EVENT = "app:used";

let lastUse = 0;
let written = 0;

function stored(): number {
  try {
    return Number(localStorage.getItem(LAST_USE_KEY)) || 0;
  } catch {
    return 0; // private browsing: this tab's own memory is enough
  }
}

export function markUse(now = Date.now()): void {
  lastUse = now;
  if (Math.abs(now - written) < WRITE_EVERY_MS) return;
  written = now;
  try { localStorage.setItem(LAST_USE_KEY, String(now)); } catch { /* memory only */ }
}

/** A new session starts counting now. */
export function startUse(): void {
  written = 0;
  markUse();
}

/** Milliseconds left before the logout; 0 or less when it is due. */
export function idleTimeLeft(now = Date.now()): number {
  const last = Math.max(lastUse, stored());
  // Never recorded (first opening with this version), or the clock was set back.
  if (!last || last > now + WRITE_EVERY_MS) {
    startUse();
    return IDLE_LIMIT_MS;
  }
  return IDLE_LIMIT_MS - (now - last);
}

export const isIdle = () => idleTimeLeft() <= 0;
export const signalUse = () => { window.dispatchEvent(new Event(APP_USED_EVENT)); };
