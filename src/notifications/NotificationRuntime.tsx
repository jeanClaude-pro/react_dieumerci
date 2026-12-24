import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { useAuth } from "../hooks/useAuth";
import { safeNotificationUrl } from "./logic";
import { notificationTexts } from "./presentation";
import { reconcilePush, teardownPush } from "./push";
import { applySync, startNotifications, stopNotifications } from "./store";
import { SESSION_RECHECK_EVENT, teardownNotifications } from "./session";

/**
 * Runs the notification system for an administrator only (server-validated
 * role from the session check). Other roles never open a stream, never fetch
 * notifications and never register a device.
 */
export default function NotificationRuntime() {
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const isAdmin = Boolean(token && user?.role === "admin" && user.isActive !== false);
  const uid = isAdmin ? user!.id : null;

  useEffect(() => {
    if (!uid) {
      stopNotifications();
      return;
    }
    startNotifications(uid, {
      onRevoked: () => {
        // The server says this account may no longer receive notifications
        // (role changed, deactivated, session ended): clean up and let the
        // session check decide what happens next.
        void teardownNotifications(null);
        window.dispatchEvent(new Event(SESSION_RECHECK_EVENT));
      },
      onArrival: (item) => {
        if (item.priority !== "high" || document.visibilityState !== "visible") return;
        toast.info(t("notifications.newHighPriority", { title: notificationTexts(t, item).title }), {
          toastId: `notification-${item.id}`,
          autoClose: 6000,
          onClick: () => navigate(`/notifications?open=${item.id}`),
        });
      },
    });
    return () => stopNotifications();
    // t/navigate are stable enough; restarting the stream on language change is not wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  // Device subscription follows the current session and language, never prompting.
  useEffect(() => {
    if (!uid) return;
    void reconcilePush(i18n.language === "en" ? "en" : "fr");
  }, [uid, i18n.language]);

  // An administrator logged out for inactivity left this device registered:
  // somebody else signing in on it must not receive those alerts.
  const isOther = Boolean(token && user && !isAdmin);
  useEffect(() => { if (isOther) void teardownPush(null); }, [isOther]);

  // Messages from the service worker: push counts and notification clicks.
  useEffect(() => {
    const container = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    if (!uid || !container) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: unknown; rev?: number; unread?: number } | null;
      if (data?.type === "notifications:sync") applySync({ rev: data.rev, unread: data.unread }, { remote: true });
      if (data?.type === "notifications:open") navigate(safeNotificationUrl(data.url));
      if (data?.type === "notifications:resubscribed") void reconcilePush(i18n.language === "en" ? "en" : "fr");
    };
    container.addEventListener("message", onMessage);
    return () => container.removeEventListener("message", onMessage);
  }, [uid, navigate, i18n.language]);

  return null;
}
