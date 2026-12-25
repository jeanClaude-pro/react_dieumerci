import { useRef, useState } from "react";
import { CalendarDays, MessageSquarePlus, Send } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { announceApprovalChange } from "../../approvals/changeRequests";
import { closingApi, type Declaration, type OwnClosing } from "../../cashClosing/api";
import { longDay } from "../../cashClosing/format";
import { inDollars, parseCash } from "../../cashClosing/logic";
import { ApiError } from "../../lib/request";
import { ActionDialog, CashAmount, CashInput } from "./parts";

export type Mode = "declare" | "resubmit" | "correct";

/** Counting the drawer: the same form for the supervisor and for an administrator. */
export default function DeclarationForm({ mode, initial, rate, businessDate, byAdmin = false, onDone, onCancel, onStale }: {
  mode: Mode;
  initial: OwnClosing | null;
  rate: number | null;
  businessDate: string;
  /** An administrator corrects directly: no approval is announced. */
  byAdmin?: boolean;
  onDone: () => void;
  onCancel?: () => void;
  /** The server says the day changed meanwhile: reload instead of retrying. */
  onStale: () => void;
}) {
  const { t } = useTranslation();
  // A new count starts empty: the former figures are not suggested again.
  const start = mode === "resubmit" ? null : initial;
  const [usd, setUSD] = useState(start ? String(inDollars(start.physicalCashUSD, start.physicalCashFC, start.exchangeRate ?? rate)) : "");
  const [observations, setObservations] = useState(start?.observations ?? "");
  const [noting, setNoting] = useState(Boolean(start?.observations));
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  // The same key is kept until the declaration changes: after a lost
  // connection, sending again can never record a second closing.
  const attempt = useRef({ key: "", content: "" });

  const usdValue = parseCash(usd);
  const valid = usdValue !== null;
  const declaration = (): Declaration => ({ physicalCashUSD: usdValue ?? 0, observations: observations.trim() });

  const run = async (work: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (reason) {
      setError((reason as Error).message);
      if (reason instanceof ApiError && ["ALREADY_DECLARED", "NOT_REJECTED", "NOT_CORRECTABLE"].includes(reason.code)) {
        toast.error(reason.message);
        onStale();
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const send = (reason: string) => run(async () => {
    const body = declaration();
    if (mode === "correct") {
      await closingApi.correct(initial!.id, { ...body, reason });
      toast.info(t("cashClosing.correctionSent"));
      announceApprovalChange();
    } else if (mode === "resubmit") {
      await closingApi.resubmit(initial!.id, body);
      toast.success(t("cashClosing.submittedOk"));
    } else {
      const content = JSON.stringify(body);
      if (attempt.current.content !== content) attempt.current = { key: crypto.randomUUID(), content };
      await closingApi.submit(body, attempt.current.key);
      toast.success(t("cashClosing.submittedOk"));
    }
    setReviewing(false);
    onDone();
  });

  return (
    <section className="card closing-form" aria-labelledby={`closing-form-${mode}`}>
      <header className="closing-form-head">
        <div>
          <p className="closing-day"><CalendarDays aria-hidden="true" />{longDay(businessDate)}</p>
          <h2 id={`closing-form-${mode}`} className="closing-question">{t(`cashClosing.form.title.${mode}`)}</h2>
          <p className="section-help">{t(`cashClosing.form.help.${mode}`)}</p>
        </div>
      </header>
      <form className="card-body grid gap-4" onSubmit={(event) => { event.preventDefault(); if (valid) { setError(""); setReviewing(true); } }}>
        {!rate && <div className="alert alert-warning" role="alert">{t("cashClosing.noRate")}</div>}
        <CashInput value={usd} onChange={setUSD} invalid={usd !== "" && usdValue === null} disabled={busy} />
        <p className="field-hint">{t("cashClosing.form.zeroHint")}</p>
        {noting ? <label className="field">
          <span className="field-label">{t("cashClosing.observations")} {t("common.optional")}</span>
          <textarea className="input" rows={2} maxLength={1000} value={observations} onChange={(event) => setObservations(event.target.value)} disabled={busy} />
        </label> : <button type="button" className="btn btn-ghost btn-sm closing-add-note" onClick={() => setNoting(true)}><MessageSquarePlus aria-hidden="true" />{t("cashClosing.addNote")}</button>}
        {error && !reviewing && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="closing-actions">
          {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>{t("common.cancel")}</button>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={!valid || !rate || busy}><Send aria-hidden="true" />{t("cashClosing.review")}</button>
        </div>
      </form>
      {reviewing && (
        <ActionDialog title={t("cashClosing.confirm.title")} confirm={t(mode === "correct" ? "cashClosing.sendCorrection" : "cashClosing.submit")} busy={busy} error={error}
          reasonLabel={mode === "correct" ? t("cashClosing.correctionReason") : undefined} onClose={() => setReviewing(false)} onConfirm={(reason) => void send(reason)}>
          <p>{t("cashClosing.confirm.body", { date: longDay(businessDate) })}</p>
          <CashAmount usd={usdValue ?? 0} />
          {usdValue === 0 && <div className="alert alert-warning">{t("cashClosing.confirm.zero")}</div>}
          {observations.trim() && <p className="closing-note">“{observations.trim()}”</p>}
          <p className="field-hint">{t(mode === "correct" ? "cashClosing.confirm.correctionHint" : byAdmin ? "cashClosing.confirm.hintAdmin" : "cashClosing.confirm.hint")}</p>
        </ActionDialog>
      )}
    </section>
  );
}
