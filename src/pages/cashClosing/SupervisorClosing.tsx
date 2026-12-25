import { useCallback, useEffect, useState } from "react";
import { Banknote, CheckCircle2, HandCoins, PencilLine, Send } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import MyChangeRequests from "../../components/approvals/MyChangeRequests";
import PageHeader from "../../components/ui/PageHeader";
import { ErrorState, Skeleton } from "../../components/ui/States";
import { closingApi, type OwnClosing, type TodayState } from "../../cashClosing/api";
import { formatDateTime } from "../../i18n/format";
import { useLiveRefresh } from "../../lib/live";
import { longDay } from "../../cashClosing/format";
import DeclarationForm, { type Mode } from "./DeclarationForm";
import { CashAmount, StatusBadge } from "./parts";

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
        <CashAmount usd={closing.physicalCashUSD} fc={closing.physicalCashFC} />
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
