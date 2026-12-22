import { useEffect, useState } from "react";
import { BellOff, BellRing, Smartphone } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  badgeSupported,
  currentPushState,
  disablePush,
  enablePush,
  isPromptSnoozed,
  notificationPermission,
  pushAvailability,
  snoozePrompt,
  type PushState,
} from "../../notifications/push";

/**
 * Explains device notifications and offers the explicit "Activer les
 * notifications" button. Never requests permission by itself. `compact`
 * (dropdown) only appears while notifications can still be enabled and the
 * invitation was not postponed.
 */
export default function NotificationPermissionCard({ compact = false }: { compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const availability = pushAvailability();
  const [state, setState] = useState<PushState | "checking">("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snoozed, setSnoozed] = useState(isPromptSnoozed);

  useEffect(() => {
    let cancelled = false;
    void currentPushState().then((value) => { if (!cancelled) setState(value); });
    return () => { cancelled = true; };
  }, []);

  const lang = i18n.language === "en" ? "en" : "fr";

  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await enablePush(lang);
      setState(result);
      if (result === "server-disabled") setError(t("notifications.push.serverDisabled"));
    } catch {
      setError(t("notifications.push.failed"));
      setState(notificationPermission() === "denied" ? "denied" : "disabled");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      setState(await disablePush());
    } finally {
      setBusy(false);
    }
  };

  if (compact) {
    if (availability !== "supported" || state !== "disabled" || snoozed) return null;
    return <div className="notif-invite">
      <BellRing aria-hidden="true" />
      <p>{t("notifications.push.intro")}</p>
      <div className="notif-invite-actions">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void enable()}>
          {busy ? t("notifications.push.enabling") : t("notifications.push.enable")}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { snoozePrompt(); setSnoozed(true); }}>
          {t("notifications.push.later")}
        </button>
      </div>
      {error && <p className="notif-invite-error" role="alert">{error}</p>}
    </div>;
  }

  let message: string;
  if (availability === "ios-install-required") message = t("notifications.push.iosInstall");
  else if (availability === "insecure") message = t("notifications.push.insecure");
  else if (availability === "unsupported") message = t("notifications.push.unsupported");
  else if (state === "denied") message = t("notifications.push.denied");
  else if (state === "enabled") message = t("notifications.push.enabled");
  else if (state === "server-disabled") message = t("notifications.push.serverDisabled");
  else message = t("notifications.push.disabled");

  const Icon = availability === "ios-install-required" ? Smartphone : state === "enabled" ? BellRing : BellOff;

  return <section className="card card-body notif-permission" aria-labelledby="notif-permission-title">
    <div className="notif-permission-head">
      <span className={`notif-permission-icon ${state === "enabled" ? "is-on" : ""}`} aria-hidden="true"><Icon /></span>
      <div>
        <h2 id="notif-permission-title">{t("notifications.push.title")}</h2>
        <p>{t("notifications.push.intro")}</p>
      </div>
    </div>
    <p className="notif-permission-status" role="status" aria-live="polite">{state === "checking" ? t("common.loading") : message}</p>
    {badgeSupported() && <p className="notif-permission-hint">{t("notifications.push.badgeHint")}</p>}
    {error && <p className="notif-invite-error" role="alert">{error}</p>}
    {availability === "supported" && state !== "checking" && state !== "denied" && state !== "server-disabled" && <div className="notif-permission-actions">
      {state === "enabled"
        ? <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void disable()}>{t("notifications.push.disable")}</button>
        : <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void enable()}>
          {busy ? t("notifications.push.enabling") : t("notifications.push.enable")}
        </button>}
    </div>}
  </section>;
}
