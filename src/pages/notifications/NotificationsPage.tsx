import ExportButtons from "../../exports/ExportButtons";
import { formatStamp } from "../../i18n/format";
import { notificationTexts } from "../../notifications/presentation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, CheckCheck, RefreshCw, Trash2 } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import PageHeader from "../../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../../components/ui/States";
import Dialog from "../../components/ui/Dialog";
import NotificationRow from "../../components/notifications/NotificationRow";
import NotificationPermissionCard from "../../components/notifications/NotificationPermissionCard";
import { useOpenNotification } from "../../components/notifications/useOpenNotification";
import * as api from "../../notifications/api";
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_PRIORITIES,
  groupByDay,
  mergeItems,
  type NotificationCategory,
} from "../../notifications/logic";
import {
  clearRead,
  forgetRecent,
  markAllRead,
  markRead,
  markUnread,
  patchRecent,
  removeNotification,
  useNotificationState,
} from "../../notifications/store";
import type { NotificationFilters, NotificationItem, NotificationPreferences } from "../../notifications/types";

const PAGE_SIZE = 20;
const EMPTY_FILTERS: NotificationFilters = { status: "all", category: "", priority: "" };
const OPEN_ID = /^[a-f0-9]{24}$/;

/** Administrator notification centre: history, filters, actions and device settings. */
export default function NotificationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const live = useNotificationState();
  const openNotification = useOpenNotification();
  const [filters, setFilters] = useState<NotificationFilters>(EMPTY_FILTERS);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const filtersKey = JSON.stringify(filters);

  // A notification link (?open=<id>, from a system notification): resolve it once.
  const openParam = searchParams.get("open");
  const handledOpen = useRef<string | null>(null);
  useEffect(() => {
    if (!openParam || !OPEN_ID.test(openParam) || handledOpen.current === openParam) return;
    handledOpen.current = openParam;
    void openNotification({ id: openParam }).then((result) => {
      if (result !== "opened") navigate("/notifications", { replace: true });
    });
  }, [openParam, openNotification, navigate]);

  const load = useCallback(async ({ append = false }: { append?: boolean } = {}) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    if (append) setLoadingMore(true);
    else setStatus((current) => (current === "ready" ? current : "loading"));
    try {
      const page = await api.fetchNotifications({ ...filters, cursor: append ? cursor : null, limit: PAGE_SIZE }, controller.signal);
      if (controller.signal.aborted) return;
      setItems((current) => (append ? mergeItems(current, page.items) : page.items));
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
      setStatus("ready");
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
      if (!append) setStatus("error");
      else toast.error(t("notifications.loadFailed"));
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersKey, cursor, t]);

  // Reload on filter change, and when the server reports changes made elsewhere
  // (another device, the bell, a new event).
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersKey, live.listVersion]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const groups = useMemo(() => groupByDay(items), [items]);
  const unread = live.sync?.unread ?? 0;
  const hasRead = items.some((item) => item.read);
  const filtered = filtersKey !== JSON.stringify(EMPTY_FILTERS);

  const act = async (id: string | null, action: () => Promise<unknown>, apply: () => void) => {
    setBusyId(id);
    try {
      await action();
      apply(); // once the server has confirmed
    } catch {
      toast.error(t("notifications.actionFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const toggleRead = (item: NotificationItem) => {
    const next = { ...item, read: !item.read };
    void act(item.id, () => (item.read ? markUnread(item.id) : markRead(item.id)), () => {
      setItems((current) => current.map((entry) => (entry.id === item.id ? next : entry))
        .filter((entry) => filters.status === "all" || (filters.status === "unread" ? !entry.read : entry.read)));
      patchRecent(next);
    });
  };

  const remove = (item: NotificationItem) => {
    void act(item.id, () => removeNotification(item.id), () => {
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      forgetRecent([item.id]);
    });
  };

  const open = async (item: NotificationItem) => {
    if ((await openNotification(item)) !== "failed") setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, read: true } : entry)));
  };

  const readAll = () => void act(null, markAllRead, () => setItems((current) => current.map((entry) => ({ ...entry, read: true }))
    .filter((entry) => filters.status !== "unread" || !entry.read)));

  const clearAllRead = () => {
    setConfirmClear(false);
    void act(null, clearRead, () => setItems((current) => current.filter((entry) => !entry.read)));
  };

  const setFilter = <K extends keyof NotificationFilters>(key: K, value: NotificationFilters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));

  return <div className="page notif-page">
    <PageHeader
      eyebrow={t("nav.sections.steering", { defaultValue: "Pilotage" })}
      icon={<Bell aria-hidden="true" />}
      title={t("notifications.title")}
      description={t("notifications.subtitle")}
      actions={<>
        <ExportButtons disabled={!items.length} prepare={() => ({
          name: "notifications", title: t("notifications.title"), subtitle: t("period.today"),
          columns: [{ label: t("common.date"), width: 20 }, { label: t("notifications.filters.category"), width: 20 }, { label: t("exports.col.message"), width: 110 }],
          rows: items.map((item) => { const { title, body } = notificationTexts(t, item); return [formatStamp(item.createdAt), t(`notifications.categories.${item.category}`), [title, body].filter(Boolean).join(" : ")]; }),
        })} />
        <button type="button" className="btn btn-secondary" onClick={() => void load()} aria-label={t("common.refresh")}>
          <RefreshCw aria-hidden="true" /><span className="hide-sm">{t("common.refresh")}</span>
        </button>
        <button type="button" className="btn btn-primary" disabled={unread === 0} onClick={readAll}>
          <CheckCheck aria-hidden="true" />{t("notifications.markAllRead")}
        </button>
      </>}
    />

    <NotificationPermissionCard />
    <NotificationPreferencesCard />

    <section className="card card-body notif-filters" aria-label={t("notifications.filters.label")}>
      <div className="notif-status-tabs" role="tablist" aria-label={t("notifications.filters.status")}>
        {(["all", "unread", "read"] as const).map((value) => <button key={value} type="button" role="tab"
          aria-selected={filters.status === value} className={filters.status === value ? "is-active" : ""}
          onClick={() => setFilter("status", value)}>
          {t(`notifications.filters.${value}`)}{value === "unread" && unread > 0 ? ` (${unread > 99 ? "99+" : unread})` : ""}
        </button>)}
      </div>
      <div className="notif-filter-grid">
        <label><span>{t("notifications.filters.category")}</span>
          <select className="input" value={filters.category} onChange={(event) => setFilter("category", event.target.value as NotificationFilters["category"])}>
            <option value="">{t("notifications.filters.anyCategory")}</option>
            {NOTIFICATION_CATEGORIES.map((value) => <option key={value} value={value}>{t(`notifications.categories.${value}`)}</option>)}
          </select>
        </label>
        <label><span>{t("notifications.filters.priority")}</span>
          <select className="input" value={filters.priority} onChange={(event) => setFilter("priority", event.target.value as NotificationFilters["priority"])}>
            <option value="">{t("notifications.filters.anyPriority")}</option>
            {NOTIFICATION_PRIORITIES.map((value) => <option key={value} value={value}>{t(`notifications.priorities.${value}`)}</option>)}
          </select>
        </label>
      </div>
      <div className="notif-filter-actions">
        {filtered && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilters(EMPTY_FILTERS)}>{t("notifications.filters.reset")}</button>}
        <button type="button" className="btn btn-danger-soft btn-sm" disabled={!hasRead} onClick={() => setConfirmClear(true)}>
          <Trash2 aria-hidden="true" />{t("notifications.clearRead")}
        </button>
      </div>
    </section>

    <section className="card notif-history" aria-live="polite" aria-busy={status === "loading"}>
      {status === "loading" && !items.length ? (
        <div className="notif-skeletons">{[0, 1, 2, 3, 4].map((key) => <Skeleton key={key} className="notif-skeleton" />)}</div>
      ) : status === "error" ? (
        <ErrorState action={<button type="button" className="btn btn-secondary" onClick={() => void load()}>{t("common.retry")}</button>}>
          {t("notifications.loadFailed")}
        </ErrorState>
      ) : items.length === 0 ? (
        <EmptyState title={t("notifications.emptyTitle")} icon={<Bell aria-hidden="true" />}>
          {filtered ? t("notifications.emptyFiltered") : t("notifications.emptyBody")}
        </EmptyState>
      ) : (
        <>
          {groups.map(({ group, items: groupItems }) => <div key={group} className="notif-group">
            <h2 className="notif-group-title">{t(`notifications.groups.${group}`)}</h2>
            <ul className="notif-list">
              {groupItems.map((item) => <NotificationRow key={item.id} item={item} busy={busyId === item.id}
                onOpen={(entry) => void open(entry)} onToggleRead={toggleRead} onDelete={remove} />)}
            </ul>
          </div>)}
          {hasMore && <div className="notif-more">
            <button type="button" className="btn btn-secondary" disabled={loadingMore} onClick={() => void load({ append: true })}>
              {loadingMore ? t("common.loading") : t("notifications.loadMore")}
            </button>
          </div>}
        </>
      )}
    </section>

    {confirmClear && <Dialog label={t("notifications.clearRead")} onClose={() => setConfirmClear(false)}>
      <div className="notif-confirm">
        <h2>{t("notifications.clearRead")}</h2>
        <p>{t("notifications.clearReadConfirm")}</p>
        <div className="notif-confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmClear(false)}>{t("common.cancel")}</button>
          <button type="button" className="btn btn-danger" onClick={clearAllRead}>{t("common.delete")}</button>
        </div>
      </div>
    </Dialog>}
  </div>;
}

function NotificationPreferencesCard() {
  const { t } = useTranslation();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api.fetchPreferences(controller.signal).then(setPrefs).catch(() => undefined);
    return () => controller.abort();
  }, []);

  if (!prefs) return null;

  const save = async (update: Partial<NotificationPreferences>) => {
    const before = prefs;
    setPrefs({ ...prefs, ...update });
    setSaving(true);
    try {
      setPrefs(await api.savePreferences(update));
    } catch {
      setPrefs(before);
      toast.error(t("notifications.settings.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const toggleCategory = (category: NotificationCategory) => {
    const muted = prefs.mutedCategories.includes(category)
      ? prefs.mutedCategories.filter((value) => value !== category)
      : [...prefs.mutedCategories, category];
    void save({ mutedCategories: muted });
  };

  return <details className="card notif-prefs">
    <summary>{t("notifications.settings.title")}</summary>
    <label className="notif-check">
      <input type="checkbox" checked={prefs.highPriorityOnly} disabled={saving} onChange={(event) => void save({ highPriorityOnly: event.target.checked })} />
      <span>{t("notifications.settings.highPriorityOnly")}</span>
    </label>
    <fieldset disabled={saving}>
      <legend>{t("notifications.settings.muted")}</legend>
      <p className="notif-permission-hint">{t("notifications.settings.mutedHint")}</p>
      <div className="notif-check-grid">
        {NOTIFICATION_CATEGORIES.map((category) => <label key={category} className="notif-check">
          <input type="checkbox" checked={prefs.mutedCategories.includes(category)} onChange={() => toggleCategory(category)} />
          <span>{t(`notifications.categories.${category}`)}</span>
        </label>)}
      </div>
    </fieldset>
  </details>;
}
