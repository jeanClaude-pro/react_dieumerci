import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, CheckCheck } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { formatBadgeCount } from "../../notifications/logic";
import { markAllRead, markRead, markUnread, refreshRecent, useNotificationState } from "../../notifications/store";
import type { NotificationItem } from "../../notifications/types";
import { Skeleton } from "../ui/States";
import NotificationRow from "./NotificationRow";
import NotificationPermissionCard from "./NotificationPermissionCard";
import { useOpenNotification } from "./useOpenNotification";

/**
 * Bell with the unread counter. Desktop/tablet: a light dropdown with the
 * latest notifications. Phone: opens the notification page.
 * Rendered only for administrators (the parent checks the server role).
 */
export default function NotificationBell({ variant = "sidebar" }: { variant?: "sidebar" | "tab" }) {
  const { t } = useTranslation();
  const state = useNotificationState();
  const navigate = useNavigate();
  const location = useLocation();
  const isPhone = useMediaQuery("(max-width: 639px)");
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [pulse, setPulse] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const openNotification = useOpenNotification();
  const unread = state.sync?.unread ?? 0;
  const badge = formatBadgeCount(unread);
  const label = unread > 0 ? `${t("notifications.bell")} — ${t("notifications.unreadLabel", { count: unread })}` : t("notifications.bell");

  // A subtle pulse when something new arrives (disabled by reduced motion in CSS).
  const lastArrivals = useRef(state.arrivals);
  useEffect(() => {
    if (state.arrivals === lastArrivals.current) return;
    lastArrivals.current = state.arrivals;
    setPulse(true);
    const timer = window.setTimeout(() => setPulse(false), 900);
    return () => window.clearTimeout(timer);
  }, [state.arrivals]);

  useEffect(() => setOpen(false), [location.pathname]);

  const place = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(400, window.innerWidth - 16);
    const left = Math.min(Math.max(8, rect.right + 8), window.innerWidth - width - 8);
    const top = Math.min(Math.max(8, rect.top), Math.max(8, window.innerHeight - 480));
    setPosition({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    void refreshRecent();
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>("[data-notification-item]") ?? []);
      if (!items.length) return;
      event.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLElement);
      const next = event.key === "ArrowDown" ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
      items[index < 0 ? 0 : next].focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>("[data-notification-item], button")?.focus(), 0);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    if (isPhone || variant === "tab") {
      navigate("/notifications");
      return;
    }
    setOpen((value) => !value);
  };

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch {
      toast.error(t("notifications.actionFailed"));
    }
  };

  const onOpenItem = async (item: NotificationItem) => {
    setOpen(false);
    await openNotification(item);
  };

  const panel = open && position ? createPortal(
    <div ref={panelRef} id={panelId} className="notif-dropdown" role="dialog" aria-label={t("notifications.title")}
      style={{ top: position.top, left: position.left }}>
      <header className="notif-dropdown-head">
        <div>
          <h2>{t("notifications.title")}</h2>
          <p>{unread > 0 ? t("notifications.unreadLabel", { count: unread }) : t("notifications.noUnread")}</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" disabled={unread === 0} onClick={() => void run(markAllRead)}>
          <CheckCheck aria-hidden="true" />{t("notifications.markAllRead")}
        </button>
      </header>
      <NotificationPermissionCard compact />
      {state.recentStatus === "loading" && !state.recent.length ? (
        <div className="notif-skeletons" aria-busy="true">
          {[0, 1, 2].map((key) => <Skeleton key={key} className="notif-skeleton" />)}
        </div>
      ) : state.recentStatus === "error" && !state.recent.length ? (
        <p className="notif-dropdown-empty" role="alert">{t("notifications.loadFailed")}</p>
      ) : state.recent.length === 0 ? (
        <p className="notif-dropdown-empty">{t("notifications.emptyTitle")}</p>
      ) : (
        <ul className="notif-list" aria-label={t("notifications.recent")}>
          {state.recent.map((item) => <NotificationRow key={item.id} item={item} compact
            onOpen={(entry) => void onOpenItem(entry)}
            onToggleRead={(entry) => void run(() => (entry.read ? markUnread(entry.id) : markRead(entry.id)))} />)}
        </ul>
      )}
      <footer className="notif-dropdown-foot">
        <Link to="/notifications" onClick={() => setOpen(false)}>{t("notifications.viewAll")}</Link>
      </footer>
    </div>,
    document.body,
  ) : null;

  return <>
    <button ref={buttonRef} type="button" onClick={toggle}
      className={`notif-bell notif-bell-${variant} ${pulse ? "is-pulsing" : ""} ${location.pathname === "/notifications" ? "is-active" : ""}`}
      aria-label={label} title={label}
      {...(variant === "sidebar" && !isPhone ? { "aria-haspopup": "dialog" as const, "aria-expanded": open, "aria-controls": open ? panelId : undefined } : {})}>
      <span className="notif-bell-icon tab-icon">
        <Bell aria-hidden="true" />
        {badge && <span className="notif-bell-badge" aria-hidden="true">{badge}</span>}
      </span>
      {variant === "tab" && <span>{t("notifications.short")}</span>}
    </button>
    {panel}
  </>;
}
