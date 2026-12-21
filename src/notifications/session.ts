/**
 * Logout / session-end clean-up for notifications. Safe to call several times
 * and from outside React (session invalidation).
 */
import { clearBadgeState } from "./badgeState";
import { stopNotifications } from "./store";
import { teardownPush } from "./push";

/** Asks AuthProvider to re-check the session with the server now. */
export const SESSION_RECHECK_EVENT = "session:recheck";

export async function teardownNotifications(token: string | null, timeoutMs = 3000): Promise<void> {
  stopNotifications();
  const work = (async () => {
    await clearBadgeState(typeof navigator !== "undefined" ? (navigator as Navigator) : undefined);
    try {
      // Closes the system notifications already shown on this device.
      const controller = typeof navigator !== "undefined" ? navigator.serviceWorker?.controller : null;
      controller?.postMessage({ type: "notifications:logout" });
    } catch {
      /* no service worker */
    }
    await teardownPush(token);
  })();
  await Promise.race([work.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}
