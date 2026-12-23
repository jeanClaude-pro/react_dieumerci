import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CalendarDays, Check, CornerDownRight, HandCoins, PencilLine, RefreshCw, Scale, Sunrise, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import Dialog from "../../components/ui/Dialog";
import { ErrorState, Skeleton } from "../../components/ui/States";
import { closingApi, type CashLine, type ClosingDetail as Detail, type ClosingEvent, type FullClosing } from "../../cashClosing/api";
import { hidesCurrencyGap, parseCash } from "../../cashClosing/logic";
import { ApiError } from "../../lib/request";
import { formatDateTime, formatFC, formatNumber, formatUSD } from "../../i18n/format";
import { longDay, signedFC, signedUSD } from "../../cashClosing/format";
import { ActionDialog, CashInputs, CashPair, OutcomeBadge, ReviewBadge, StatusBadge } from "./parts";

type Action = "validate" | "reject" | "reconcile" | "carry-forward" | "adjust-opening" | "correction" | "settle";
type Destination = "next" | "day" | "taken";

function Reconciliation({ closing }: { closing: FullClosing }) {
  const { t } = useTranslation();
  const { breakdown: part } = closing;
  const line = (label: string, value: CashLine, sign: "" | "+" | "−") => (
    <tr>
      <th scope="row">{sign && <span aria-hidden="true">{sign} </span>}{label}{value.count > 0 && <small> · {value.count}</small>}</th>
      <td className="num">{formatUSD(value.nativeUSD)}</td><td className="num">{formatFC(value.nativeFC)}</td>
    </tr>
  );
  return (
    <div className="table-scroll">
      <table className="closing-table">
        <caption className="sr-only">{t("cashClosing.detail.drawer")}</caption>
        <thead><tr><th scope="col">{t("cashClosing.detail.drawer")}</th><th scope="col" className="num">USD</th><th scope="col" className="num">FC</th></tr></thead>
        <tbody>
          {line(t("cashClosing.opening"), part.opening, "")}
          {line(t("cashClosing.detail.cashSales"), part.cashSales, "+")}
          {line(t("cashClosing.detail.cashEntries"), part.cashEntries, "+")}
          {line(t("cashClosing.detail.cashExpenses"), part.cashExpenses, "−")}
          <tr className="is-total"><th scope="row">{t("cashClosing.expected")}</th><td className="num">{formatUSD(closing.expectedNativeUSD)}</td><td className="num">{formatFC(closing.expectedNativeFC)}</td></tr>
          <tr><th scope="row">{t("cashClosing.declared")}</th><td className="num">{formatUSD(closing.physicalCashUSD)}</td><td className="num">{formatFC(closing.physicalCashFC)}</td></tr>
          <tr className="is-total"><th scope="row">{t("cashClosing.discrepancy")}</th><td className="num">{signedUSD(closing.nativeDiscrepancyUSD)}</td><td className="num">{signedFC(closing.nativeDiscrepancyFC)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

/** Expenses whose money left on another day than their validation: they explain a difference. */
function Handover({ closing }: { closing: FullClosing }) {
  const { t } = useTranslation();
  const both = (value: CashLine) => [value.nativeUSD && formatUSD(value.nativeUSD), value.nativeFC && formatFC(value.nativeFC)].filter(Boolean).join(" + ");
  return <>
    {(["toHandOver", "earlierHandedOver"] as const).map((key) => {
      const value = closing.breakdown[key];
      return value && value.count > 0 && (
        <div key={key} className="alert alert-info" role="note"><HandCoins aria-hidden="true" /><span>
          <strong className="num">{t(`cashClosing.handover.${key}`, { count: value.count, amount: both(value) })}</strong> {t(`cashClosing.handover.${key}Help`)}
        </span></div>
      );
    })}
  </>;
}

function History({ events }: { events: ClosingEvent[] }) {
  const { t } = useTranslation();
  const FIELDS = ["physicalCashUSD", "physicalCashFC", "expectedPhysicalCashUSD", "expectedNativeUSD", "expectedNativeFC", "theoreticalNetCashUSD", "discrepancyUSD"];
  const show = (field: string, value: unknown) => (typeof value !== "number" ? "—" : field.endsWith("FC") ? formatFC(value) : formatUSD(value));
  return (
    <ol className="closing-history">
      {events.map((event) => {
        const changes = event.before && event.after ? FIELDS.filter((field) => field in event.before! && field in event.after! && event.before![field] !== event.after![field]) : [];
        return (
          <li key={event._id}>
            <strong>{t(`cashClosing.events.${event.type}`)}</strong>
            <span>{event.actorName || t("cashClosing.system")}{event.approvedByName ? ` · ${t("cashClosing.approvedBy", { name: event.approvedByName })}` : ""} · {formatDateTime(event.at)}</span>
            {event.reason && <em>“{event.reason}”</em>}
            {changes.map((field) => <span key={field} className="num">{t(`cashClosing.fields.${field}`)} : {show(field, event.before![field])} → {show(field, event.after![field])}</span>)}
          </li>
        );
      })}
    </ol>
  );
}

export default function ClosingDetail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { t } = useTranslation();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [usd, setUSD] = useState("");
  const [fc, setFC] = useState("");
  // What becomes of the validated cash.
  const [destination, setDestination] = useState<Destination>("next");
  const [day, setDay] = useState("");
  // The chosen day is closed or already open: said by the server, then confirmed.
  const [mustConfirm, setMustConfirm] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      setDetail(await closingApi.detail(id));
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const closing = detail?.closing;
  const open = (next: Action) => {
    setActionError("");
    if (closing && next === "correction") { setUSD(String(closing.physicalCashUSD)); setFC(String(closing.physicalCashFC)); }
    if (closing && next === "adjust-opening") { setUSD(String(closing.carriedForwardUSD ?? 0)); setFC(String(closing.carriedForwardFC ?? 0)); setDay(closing.carryForwardBusinessDate ?? ""); }
    if (next === "settle") { setDestination("next"); setDay(""); setMustConfirm(false); }
    setAction(next);
  };
  const usdValue = parseCash(usd, "USD");
  const fcValue = parseCash(fc, "FC");

  const run = async (reason: string) => {
    if (!action || !closing || sending.current) return;
    sending.current = true;
    setBusy(true);
    setActionError("");
    try {
      const amounts = { physicalCashUSD: usdValue, physicalCashFC: fcValue };
      const settling = action === "settle";
      const step = settling ? (destination === "taken" ? "withdraw" : "carry-forward") : action;
      const chosenDay = destination === "day" ? { destinationDate: day } : {};
      const body = action === "correction" ? { ...amounts, observations: closing.observations, reason }
        : action === "adjust-opening" ? { ...amounts, destinationDate: day, reason }
        : step === "withdraw" ? { note: reason }
        : settling ? { ...chosenDay, ...(mustConfirm ? { confirmDestination: true, reason } : {}) }
        : { reason };
      await closingApi.act(closing._id, step, body);
      toast.success(t(`cashClosing.done.${step}`));
      setAction(null);
      onChanged();
      await load();
    } catch (reason) {
      setActionError((reason as Error).message);
      if (reason instanceof ApiError && ["DESTINATION_CLOSED", "OPENING_EXISTS"].includes(reason.code)) setMustConfirm(true);
      void load(); // the refusal may come from a change made elsewhere
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const amountsValid = usdValue !== null && fcValue !== null;
  const dialog = (title: string, confirm: string, body: React.ReactNode, options: { reason?: string; note?: string; danger?: boolean; disabled?: boolean } = {}) => (
    <ActionDialog title={title} confirm={confirm} reasonLabel={options.reason} noteLabel={options.note} danger={options.danger} disabled={options.disabled}
      busy={busy} error={actionError} onClose={() => setAction(null)} onConfirm={(reason) => void run(reason)}>{body}</ActionDialog>
  );
  const amountInputs = <CashInputs usd={usd} fc={fc} onUSD={setUSD} onFC={setFC} invalidUSD={usd !== "" && usdValue === null} invalidFC={fc !== "" && fcValue === null} disabled={busy} />;

  const carried = closing?.carryForwardStatus === "carried_forward";
  const withdrawn = closing?.carryForwardStatus === "withdrawn";
  const canSettle = closing?.status === "validated" && !carried;
  const range = detail?.carryForward;
  const dayValid = Boolean(range && day >= range.destinationDate && day <= range.lastDate);
  const choose = (next: Destination) => { setDestination(next); setMustConfirm(false); setActionError(""); if (next === "day" && !day) setDay(range?.destinationDate ?? ""); };
  const dayInput = <label className="field">
    <span className="field-label">{t("cashClosing.settle.openingDay")} *</span>
    <input className="input" type="date" required value={day} min={range?.destinationDate} max={range?.lastDate} onChange={(event) => { setDay(event.target.value); setMustConfirm(false); setActionError(""); }} aria-invalid={(day !== "" && !dayValid) || undefined} />
    {day !== "" && !dayValid ? <span className="field-error">{t("cashClosing.settle.dayInvalid")}</span> : <span className="field-hint">{day ? longDay(day) : ""}</span>}
  </label>;
  const choice = (value: Destination, icon: React.ReactNode, title: string, help: string) => (
    <label className={`choice-card ${destination === value ? "is-checked" : ""}`}>
      <input type="radio" name="cash-destination" value={value} checked={destination === value} onChange={() => choose(value)} disabled={busy} />
      <span className="choice-icon" aria-hidden="true">{icon}</span>
      <span><strong>{title}</strong><small>{help}</small></span>
    </label>
  );
  return (
    <Dialog label={t("cashClosing.detail.title")} onClose={onClose}>
      <div className="dialog-panel closing-detail">
        <header className="dialog-head">
          <div>
            <h2 className="dialog-title"><Scale aria-hidden="true" />{t("cashClosing.detail.title")}</h2>
            <p className="dialog-subtitle">{closing ? `${longDay(closing.businessDate)} · ${closing.declaredByName}` : t("common.loading")}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label={t("common.close")}><X aria-hidden="true" /></button>
        </header>
        <div className="dialog-body grid gap-5">
          {error && !detail && <ErrorState action={<button type="button" className="btn btn-primary" onClick={() => void load()}>{t("common.retry")}</button>}>{error}</ErrorState>}
          {!detail && !error && <div className="grid gap-3" role="status" aria-label={t("common.loading")}><Skeleton className="h-8 w-56" /><Skeleton className="h-40 w-full" /><Skeleton className="h-24 w-full" /></div>}
          {closing && detail && <>
            <div className="closing-badges"><StatusBadge closing={closing} /><OutcomeBadge outcome={closing.outcome} />{closing.reviewRequired && <ReviewBadge />}
              <span className="badge">{t("cashClosing.revision", { number: closing.revision })}</span></div>

            {closing.reviewRequired && <div className="alert alert-warning" role="status"><AlertTriangle aria-hidden="true" /><span>
              {t("cashClosing.reviewExplain")}{" "}
              <strong className="num">{t("cashClosing.expected")} : {formatUSD(closing.expectedNativeUSD)} + {formatFC(closing.expectedNativeFC)} → {formatUSD(detail.live.expectedNativeUSD)} + {formatFC(detail.live.expectedNativeFC)}</strong>
            </span></div>}
            {detail.correctionPending && <div className="alert alert-info" role="status"><span>{t("cashClosing.adminCorrectionPending")} <Link to="/admin/sale-edit-approvals" className="link-button">{t("nav.items.sale-edit-approvals.label")}</Link></span></div>}
            {!closing.breakdown.openingKnown && <p className="alert alert-info">{t("cashClosing.openingUnknown")}</p>}
            {hidesCurrencyGap(closing) && <p className="alert alert-warning">{t("cashClosing.currencyGap")}</p>}

            <Reconciliation closing={closing} />
            <Handover closing={closing} />
            {!closing.currencySplitReliable && <p className="field-hint">{t("cashClosing.splitEstimate")}</p>}

            <dl className="closing-facts">
              <div><dt>{t("cashClosing.declared")}</dt><dd className="num">{formatUSD(closing.normalizedPhysicalCashUSD)}<small>{formatFC(closing.normalizedPhysicalCashFC)}</small></dd></div>
              <div><dt>{t("cashClosing.expected")}</dt><dd className="num">{formatUSD(closing.expectedPhysicalCashUSD)}<small>{formatFC(closing.expectedPhysicalCashFC)}</small></dd></div>
              <div><dt>{t("cashClosing.discrepancy")}</dt><dd className="num">{signedUSD(closing.discrepancyUSD)}<small>{signedFC(closing.discrepancyFC)}</small></dd></div>
              <div><dt>{t("cashClosing.netCash")}</dt><dd className="num">{formatUSD(closing.theoreticalNetCashUSD)}<small>{formatFC(closing.theoreticalNetCashFC)}</small></dd></div>
              <div><dt>{t("cashClosing.rate")}</dt><dd className="num">{t("approvals.rateValue", { rate: formatNumber(closing.exchangeRateSnapshot.rate) })}</dd></div>
              {closing.rateValuationUSD !== 0 && <div><dt>{t("cashClosing.rateValuation")}</dt><dd className="num">{signedUSD(closing.rateValuationUSD)}</dd></div>}
            </dl>

            <details className="closing-more">
              <summary>{t("cashClosing.detail.apart")}</summary>
              <dl className="debt-list">
                {(["awaitingPayment", "awaitingExpenses", "nonCashSales", "nonCashEntries", "nonCashExpenses"] as const).map((key) => (
                  <div key={key}><dt>{t(`cashClosing.apart.${key}`)}</dt><dd className="num">{formatUSD(closing.breakdown[key].usd)}<small>{closing.breakdown[key].count}</small></dd></div>
                ))}
              </dl>
            </details>

            {closing.observations && <div><h3 className="field-label">{t("cashClosing.observations")}</h3><p className="closing-note">“{closing.observations}”</p></div>}
            {closing.status === "rejected" && <div className="alert alert-danger"><span><strong>{t("cashClosing.rejectionReason")}</strong> {closing.rejectionReason}</span></div>}

            {carried && (
              <section className="closing-carried" aria-label={t("cashClosing.carryStatus")}>
                <p><CornerDownRight className="inline-icon" aria-hidden="true" />{t("cashClosing.carriedInfo", { date: longDay(closing.carryForwardBusinessDate!), name: closing.carriedForwardByName, at: formatDateTime(closing.carriedForwardAt) })}</p>
                {detail.carryForward.entries.length === 0 ? <p className="field-hint">{t("cashClosing.carriedEmpty")}</p> : <ul>
                  {detail.carryForward.entries.map((entry) => (
                    <li key={entry._id}><Link to={`/entryhistory?date=${closing.carryForwardBusinessDate}`} className="mono">{entry.entryId}</Link> <span className="num">{entry.enteredCurrency === "FC" ? formatFC(entry.enteredAmount) : formatUSD(entry.enteredAmount)}</span>
                      {entry.status === "reversed" && <span className="badge">{t("cashClosing.reversed")}</span>}</li>
                  ))}
                </ul>}
              </section>
            )}

            {withdrawn && (
              <section className="closing-carried" aria-label={t("cashClosing.carryStatus")}>
                <p><HandCoins className="inline-icon" aria-hidden="true" />{t("cashClosing.withdrawnInfo", { name: closing.withdrawnByName, at: formatDateTime(closing.withdrawnAt) })}</p>
                {closing.withdrawalNote && <p className="closing-note">“{closing.withdrawalNote}”</p>}
              </section>
            )}

            <section aria-labelledby="closing-history-title"><h3 id="closing-history-title" className="section-title">{t("cashClosing.detail.history")}</h3><History events={detail.events} /></section>
          </>}
        </div>
        {closing && detail && (
          <footer className="dialog-foot">
            {closing.reviewRequired && <button type="button" className="btn btn-primary" onClick={() => open("reconcile")}><RefreshCw aria-hidden="true" />{t("cashClosing.reconcile")}</button>}
            {["submitted", "validated"].includes(closing.status) && !carried && !withdrawn && <button type="button" className="btn btn-ghost" onClick={() => open("correction")} disabled={detail.correctionPending}><PencilLine aria-hidden="true" />{t("cashClosing.correct")}</button>}
            {closing.status === "submitted" && <>
              <button type="button" className="btn btn-danger-soft" onClick={() => open("reject")} disabled={detail.correctionPending}><X aria-hidden="true" />{t("cashClosing.reject")}</button>
              <button type="button" className="btn btn-primary" onClick={() => open("validate")} disabled={closing.reviewRequired || detail.correctionPending}><Check aria-hidden="true" />{t("cashClosing.validate")}</button>
            </>}
            {carried && <button type="button" className="btn btn-secondary" onClick={() => open("adjust-opening")}><PencilLine aria-hidden="true" />{t("cashClosing.adjust")}</button>}
            {canSettle && <button type="button" className={`btn ${withdrawn ? "btn-secondary" : "btn-primary"}`} onClick={() => open("settle")} disabled={closing.reviewRequired || detail.correctionPending}>
              {withdrawn ? <CornerDownRight aria-hidden="true" /> : <HandCoins aria-hidden="true" />}{t(withdrawn ? "cashClosing.settle.putBack" : "cashClosing.settle.open")}</button>}
          </footer>
        )}
      </div>

      {closing && detail && action === "validate" && dialog(t("cashClosing.validateTitle"), t("cashClosing.validate"), <>
        <p>{t("cashClosing.validateBody")}</p><CashPair usd={closing.physicalCashUSD} fc={closing.physicalCashFC} /><p><OutcomeBadge outcome={closing.outcome} /> <strong className="num">{signedUSD(closing.discrepancyUSD)}</strong></p></>)}
      {action === "reject" && dialog(t("cashClosing.rejectTitle"), t("cashClosing.reject"), <p>{t("cashClosing.rejectBody")}</p>, { reason: t("cashClosing.reason"), danger: true })}
      {closing && detail && action === "reconcile" && dialog(t("cashClosing.reconcileTitle"), t("cashClosing.reconcile"), <>
        <p>{t("cashClosing.reconcileBody")}</p>
        <dl className="closing-facts"><div><dt>{t("cashClosing.atSubmission")}</dt><dd className="num">{formatUSD(closing.expectedNativeUSD)}<small>{formatFC(closing.expectedNativeFC)}</small></dd></div>
          <div><dt>{t("cashClosing.now")}</dt><dd className="num">{formatUSD(detail.live.expectedNativeUSD)}<small>{formatFC(detail.live.expectedNativeFC)}</small></dd></div></dl></>, { reason: t("cashClosing.reason") })}
      {action === "correction" && dialog(t("cashClosing.correctTitle"), t("cashClosing.correct"), <><p>{t("cashClosing.correctBody")}</p>{amountInputs}</>, { reason: t("cashClosing.reason"), disabled: !amountsValid })}
      {action === "adjust-opening" && dialog(t("cashClosing.adjustTitle"), t("cashClosing.adjust"), <><p>{t("cashClosing.adjustBody")}</p>{amountInputs}{dayInput}</>, { reason: t("cashClosing.reason"), disabled: !amountsValid || !dayValid })}
      {closing && detail && action === "settle" && dialog(t("cashClosing.settle.title"), t(`cashClosing.settle.confirm.${destination === "taken" ? "taken" : "carry"}`), <>
        <CashPair usd={closing.physicalCashUSD} fc={closing.physicalCashFC} />
        <fieldset className="choice-list">
          <legend className="sr-only">{t("cashClosing.settle.title")}</legend>
          {choice("next", <Sunrise />, t("cashClosing.settle.next"), longDay(detail.carryForward.destinationDate))}
          {choice("day", <CalendarDays />, t("cashClosing.settle.day"), t("cashClosing.settle.dayHelp"))}
          {!withdrawn && choice("taken", <HandCoins />, t("cashClosing.settle.taken"), t("cashClosing.settle.takenHelp"))}
        </fieldset>
        {destination === "day" && dayInput}
        <p className="alert alert-info"><span>{destination === "taken" ? t("cashClosing.settle.takenNote")
          : t("cashClosing.settle.carryNote", { date: longDay(destination === "day" && dayValid ? day : detail.carryForward.destinationDate) })}</span></p>
      </>, { reason: mustConfirm ? t("cashClosing.reason") : undefined, note: destination === "taken" ? t("cashClosing.settle.note") : undefined, disabled: destination === "day" && !dayValid })}
    </Dialog>
  );
}
