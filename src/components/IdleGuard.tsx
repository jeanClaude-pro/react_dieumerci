import { useEffect, useRef, useState } from "react";
import { TimerReset } from "lucide-react";
import { useTranslation } from "react-i18next";
import { APP_USED_EVENT, IDLE_LIMIT_MS, IDLE_WARNING_MS, idleTimeLeft, markUse } from "../lib/idleSession";
import { flushUse, reportUse, stopReports } from "../lib/activityReport";
import Dialog from "./ui/Dialog";

// Real use only: neither a page refreshing itself nor a page scrolled by the app.
const USES = ["pointerdown", "pointermove", "keydown", "wheel", "touchmove", APP_USED_EVENT];
// While the warning is open only these answer it. Closing it as soon as the
// finger goes down would let the tap reach a button of the page underneath.
const ANSWERS = ["click", "keydown", APP_USED_EVENT];

/** Watches the use of the app during a session; warns, then ends the session. */
export default function IdleGuard({ onIdle }: { onIdle: () => void }) {
  const { t } = useTranslation();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const onIdleRef = useRef(onIdle);
  useEffect(() => { onIdleRef.current = onIdle; }, [onIdle]);

  useEffect(() => {
    let ended = false;
    let warned = false;
    // Compares times instead of counting: timers stop in a sleeping phone.
    const check = () => {
      if (ended) return;
      const left = idleTimeLeft();
      if (left <= 0) {
        ended = true;
        onIdleRef.current();
        return;
      }
      warned = left <= IDLE_WARNING_MS;
      setSecondsLeft(warned ? Math.ceil(left / 1000) : null);
    };
    const used = (event: Event) => {
      // The touch that wakes the app after the limit must not revive the session.
      if (ended || idleTimeLeft() <= 0) return check();
      if (warned && !ANSWERS.includes(event.type)) return;
      warned = false;
      markUse();
      reportUse();
      setSecondsLeft(null);
    };
    const events = [...new Set([...USES, ...ANSWERS])];
    check();
    const timer = window.setInterval(check, 1000);
    for (const name of events) window.addEventListener(name, used, { capture: true, passive: true });
    const hidden = () => { if (document.visibilityState === "hidden") flushUse(); };
    document.addEventListener("visibilitychange", check);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pageshow", check);
    window.addEventListener("pagehide", flushUse);
    return () => {
      ended = true;
      window.clearInterval(timer);
      for (const name of events) window.removeEventListener(name, used, { capture: true });
      document.removeEventListener("visibilitychange", check);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("pagehide", flushUse);
      stopReports();
    };
  }, []);

  if (secondsLeft === null) return null;
  // Any complete tap, click or key is the answer (see above): the button needs no handler.
  return (
    <Dialog label={t("idle.title")} onClose={() => undefined}>
      <div className="dialog-panel idle-dialog">
        <div className="dialog-body">
          <span className="idle-icon" aria-hidden="true"><TimerReset /></span>
          <h2 className="dialog-title">{t("idle.title")}</h2>
          <p>{t("idle.body", { count: IDLE_LIMIT_MS / 60_000 })}</p>
          <p className="idle-count num" role="timer">{t("idle.seconds", { count: secondsLeft })}</p>
        </div>
        <footer className="dialog-foot">
          <button type="button" className="btn btn-primary btn-lg">{t("idle.stay")}</button>
        </footer>
      </div>
    </Dialog>
  );
}
