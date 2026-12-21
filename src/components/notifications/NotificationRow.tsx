import { memo } from "react";
import { Circle, CircleDot, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { relativeTime } from "../../notifications/logic";
import { CATEGORY_ICONS, notificationTexts } from "../../notifications/presentation";
import type { NotificationItem } from "../../notifications/types";
import { currentLocale } from "../../i18n";
import { formatDateTime } from "../../i18n/format";

interface Props {
  item: NotificationItem;
  onOpen: (item: NotificationItem) => void;
  onToggleRead: (item: NotificationItem) => void;
  onDelete?: (item: NotificationItem) => void;
  compact?: boolean;
  busy?: boolean;
}

/** One notification: icon, title, short text, time, read state and actions. */
function NotificationRow({ item, onOpen, onToggleRead, onDelete, compact = false, busy = false }: Props) {
  const { t } = useTranslation();
  const { title, body } = notificationTexts(t, item);
  const Icon = CATEGORY_ICONS[item.category] ?? Circle;
  const time = relativeTime(item.createdAt, currentLocale());

  return <li className={`notif-row ${item.read ? "is-read" : "is-unread"} ${compact ? "is-compact" : ""} priority-${item.priority}`}>
    <button type="button" className="notif-row-main" onClick={() => onOpen(item)} data-notification-item=""
      aria-label={`${item.read ? "" : `${t("notifications.unreadDot")} — `}${title}. ${body} ${time}`}>
      <span className={`notif-icon cat-${item.category}`} aria-hidden="true"><Icon aria-hidden="true" /></span>
      <span className="notif-text">
        <span className="notif-title-line">
          <strong className="notif-title">{title}</strong>
          {item.priority === "high" && <span className="notif-priority">{t("notifications.highPriority")}</span>}
        </span>
        {body && <span className="notif-body">{body}</span>}
        <time className="notif-time" dateTime={item.createdAt} title={formatDateTime(item.createdAt)}>{time}</time>
      </span>
      {!item.read && <span className="notif-unread-dot" aria-hidden="true" />}
    </button>
    <div className="notif-row-actions">
      <button type="button" className="notif-action" disabled={busy} onClick={() => onToggleRead(item)}
        aria-label={item.read ? t("notifications.markUnread") : t("notifications.markRead")}
        title={item.read ? t("notifications.markUnread") : t("notifications.markRead")}>
        {item.read ? <CircleDot aria-hidden="true" /> : <Circle aria-hidden="true" />}
      </button>
      {onDelete && <button type="button" className="notif-action is-danger" disabled={busy} onClick={() => onDelete(item)}
        aria-label={t("notifications.delete")} title={t("notifications.delete")}>
        <Trash2 aria-hidden="true" />
      </button>}
    </div>
  </li>;
}

export default memo(NotificationRow);
