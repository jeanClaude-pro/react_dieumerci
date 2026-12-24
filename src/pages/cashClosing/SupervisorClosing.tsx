import { useCallback, useEffect, useRef, useState } from "react";
import { Banknote, CalendarDays, CheckCircle2, HandCoins, MessageSquarePlus, PencilLine, Send } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import MyChangeRequests from "../../components/approvals/MyChangeRequests";
import PageHeader from "../../components/ui/PageHeader";
import { ErrorState, Skeleton } from "../../components/ui/States";
import { announceApprovalChange } from "../../approvals/changeRequests";
import { closingApi, type Declaration, type OwnClosing, type TodayState } from "../../cashClosing/api";
import { parseCash, previewCash } from "../../cashClosing/logic";
import { formatDateTime, formatFC, formatUSD } from "../../i18n/format";
import { useLiveRefresh } from "../../lib/live";
import { ApiError } from "../../lib/request";
import { longDay } from "../../cashClosing/format";
import { ActionDialog, CashInputs, CashPair, StatusBadge } from "./parts";

type Mode = "declare" | "resubmit" | "correct";

function DeclarationForm({ mode, initial, rate, businessDate, onDone, onCancel, onStale }: {
  mode: Mode;
  initial: OwnClosing | null;
  rate: number | null;
  businessDate: string;
  onDone: () => void;
  onCancel?: () => void;
  /** The server says the day changed meanwhile: reload instead of retrying. */
  onStale: () => void;
}) {
  const { t } = useTranslation();
  // A new count starts empty: the former figures are not suggested again.
  const start = mode === "resubmit" ? null : initial;
  const [usd, setUSD] = useState(start ? String(start.physicalCashUSD) : "");
  const [fc, setFC] = useState(start ? String(start.physicalCashFC) : "");
  const [observations, setObservations] = useState(start?.observations ?? "");
  const [noting, setNoting] = useState(Boolean(start?.observations));
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  // The same key is kept until the declaration changes: after a lost
  // connection, sending again can never record a second closing.
  const attempt = useRef({ key: "", content: "" });

  const usdValue = parseCash(usd, "USD");
  const fcValue = parseCash(fc, "FC");
  const valid = usdValue !== null && fcValue !== null;
  const preview = previewCash(usdValue ?? 0, fcValue ?? 0, rate);
  const declaration = (): Declaration => ({ physicalCashUSD: usdValue ?? 0, physicalCashFC: fcValue ?? 0, observations: observations.trim() });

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
        <CashInputs usd={usd} fc={fc} onUSD={setUSD} onFC={setFC} invalidUSD={usd !== "" && usdValue === null} invalidFC={fc !== "" && fcValue === null} disabled={busy} />
        <p className="field-hint">{t("cashClosing.form.zeroHint")}</p>
        <output className="closing-total" aria-live="polite">
          <span>{t("cashClosing.totalCounted")}</span>
          <strong className="num">{valid && preview ? formatUSD(preview.totalUSD) : "—"}</strong>
          <small className="num">{valid && preview ? t("cashClosing.form.totalDetail", { fcInUSD: formatUSD(preview.fcInUSD), totalFC: formatFC(preview.totalFC) }) : t("cashClosing.form.totalEmpty")}</small>
        </output>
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
          <CashPair usd={usdValue ?? 0} fc={fcValue ?? 0} />
          <p className="closing-confirm-total">{t("cashClosing.totalCounted")} <strong className="num">{formatUSD(preview?.totalUSD)}</strong> <span className="num">({formatFC(preview?.totalFC)})</span></p>
          {usdValue === 0 && fcValue === 0 && <div className="alert alert-warning">{t("cashClosing.confirm.zero")}</div>}
          {observations.trim() && <p className="closing-note">“{observations.trim()}”</p>}
          <p className="field-hint">{t(mode === "correct" ? "cashClosing.confirm.correctionHint" : "cashClosing.confirm.hint")}</p>
        </ActionDialog>
      )}
    </section>
  );
}

function SubmittedCard({ closing, action }: { closing: OwnClosing; action?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <section className="card" aria-labelledby={`closing-${closing.id}`}>
      <header className="card-header">
        <div>
          <h2 id={`closing-${closing.id}`} className="section-title">{longDay(closing.businessDate)}</h2>
          <p className="section-help">{t("cashClosing.submittedBy", { name: closing.declaredByName, date: formatDateTime(closing.submittedAt) })}</p>
        </div>
        <StatusBadge closing={closing} />
      </header>
      <div className="card-body grid gap-4">
        {closing.status === "submitted" && (closing.correctionPending ? <p className="alert alert-info">{t("cashClosing.correctionPending")}</p>
          : <div className="closing-sent"><CheckCircle2 aria-hidden="true" /><div><strong>{t("cashClosing.sentTitle")}</strong><p>{t("cashClosing.awaiting")}</p></div></div>)}
        {closing.status === "validated" && <p className="alert alert-success">{t("cashClosing.validatedInfo")}</p>}
        {closing.status === "rejected" && <div className="alert alert-danger" role="status"><span><strong>{t("cashClosing.rejectionReason")}</strong> {closing.rejectionReason}</span></div>}
        <CashPair usd={closing.physicalCashUSD} fc={closing.physicalCashFC} />
        <p className="closing-confirm-total">{t("cashClosing.totalCounted")} <strong className="num">{formatUSD(closing.normalizedPhysicalCashUSD)}</strong> <span className="num">({formatFC(closing.normalizedPhysicalCashFC)})</span></p>
        {closing.observations && <p className="closing-note">“{closing.observations}”</p>}
        {action && <div className="closing-actions">{action}</div>}
      </div>
    </section>
  );
}

export default function SupervisorClosing() {
  const { t } = useTranslation();
  const [state, setState] = useState<TodayState | null>(null);
  const [error, setError] = useState("");
    const [editing, setEditing] = useState<{ mode: Mode; id: string } | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setState(await closingApi.today());
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // Only the reminder follows the scans: a count being typed is never touched.
  useLiveRefresh(["expenses"], () => {
    void closingApi.today().then(({ receiptsToScan }) => setState((current) => current && { ...current, receiptsToScan })).catch(() => undefined);
  });
  // A phone left open overnight must not show yesterday's form.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible" && !editing) void closingApi.today().then((next) => setState((current) => (current && current.businessDate === next.businessDate && !current.closing && !next.closing ? current : next))).catch(() => undefined); };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [editing]);

  const done = () => { setEditing(null); void load(); };
  const form = (mode: Mode, closing: OwnClosing | null, date: string) => (
    <DeclarationForm key={`${mode}-${closing?.id ?? date}`} mode={mode} initial={closing} businessDate={date} onDone={done} onStale={done}
      rate={(mode === "declare" ? state?.rate?.rate : closing?.exchangeRate) ?? null} onCancel={mode === "declare" ? undefined : () => setEditing(null)} />
  );
  const redo = (closing: OwnClosing) => editing?.id === closing.id
    ? form("resubmit", closing, closing.businessDate)
    : <SubmittedCard closing={closing} action={<button type="button" className="btn btn-primary" onClick={() => setEditing({ mode: "resubmit", id: closing.id })}><Send aria-hidden="true" />{t("cashClosing.countAgain")}</button>} />;

  const closing = state?.closing ?? null;
  return (
    <div className="page page-narrow closing-page">
      <PageHeader eyebrow={t("nav.sections.reports")} icon={<Banknote aria-hidden="true" />} title={t("cashClosing.title")} description={t("cashClosing.subtitleSupervisor")} />
      {error && !state ? <div className="card"><ErrorState action={<button type="button" className="btn btn-primary" onClick={() => void load()}>{t("common.retry")}</button>}>{error}</ErrorState></div>
        : !state ? <div className="card card-body grid gap-4" role="status" aria-label={t("common.loading")}><Skeleton className="h-6 w-48" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-20 w-full" /></div>
        : <>
          {state.rejected.map((item) => <div key={item.id}><p className="alert alert-warning mb-3">{t("cashClosing.redoPast")}</p>{redo(item)}</div>)}
          {!closing && Boolean(state.receiptsToScan) && <div className="alert alert-warning mb-3" role="note"><HandCoins aria-hidden="true" /><span>
            <strong>{t("cashClosing.receiptsToScan", { count: state.receiptsToScan })}</strong> {t("cashClosing.receiptsToScanHelp")} <Link to="/payment-approval" className="link-button">{t("cashClosing.receiptsToScanLink")}</Link>
          </span></div>}
          {!closing ? form("declare", state.draft, state.businessDate)
            : state.canResubmit ? redo(closing)
            : editing?.mode === "correct" ? form("correct", closing, closing.businessDate)
            : <SubmittedCard closing={closing} action={state.canCorrect && (
                <button type="button" className="btn btn-secondary" onClick={() => setEditing({ mode: "correct", id: closing.id })}><PencilLine aria-hidden="true" />{t("cashClosing.askCorrection")}</button>)} />}
          <MyChangeRequests resourceType="cashClosing" />
        </>}
    </div>
  );
}
