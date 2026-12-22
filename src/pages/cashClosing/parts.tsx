import { useId, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Clock3, CornerDownRight, HandCoins, RefreshCw, TrendingDown, TrendingUp, X, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import Dialog from "../../components/ui/Dialog";
import { formatFC, formatUSD } from "../../i18n/format";
import { displayStatus, type CarryForwardStatus, type ClosingStatus, type Outcome } from "../../cashClosing/logic";

const STATUS = {
  draft: ["", Clock3], submitted: ["badge-warning", Clock3], validated: ["badge-success", CheckCircle2],
  rejected: ["badge-danger", XCircle], carried: ["badge-info", CornerDownRight], withdrawn: ["badge-info", HandCoins],
} as const;

/** Text and icon always go with the colour. */
export function StatusBadge({ closing }: { closing: { status: ClosingStatus; carryForwardStatus?: CarryForwardStatus } }) {
  const { t } = useTranslation();
  const status = displayStatus(closing);
  const [tone, Icon] = STATUS[status];
  return <span className={`badge ${tone}`}><Icon className="w-3.5 h-3.5" aria-hidden="true" />{t(`cashClosing.status.${status}`)}</span>;
}

export function ReviewBadge() {
  const { t } = useTranslation();
  return <span className="badge badge-warning"><AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />{t("cashClosing.reviewRequired")}</span>;
}

const OUTCOME = { balanced: ["badge-success", CheckCircle2], shortage: ["badge-danger", TrendingDown], surplus: ["badge-warning", TrendingUp] } as const;

export function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  const { t } = useTranslation();
  const [tone, Icon] = OUTCOME[outcome];
  return <span className={`badge ${tone}`}><Icon className="w-3.5 h-3.5" aria-hidden="true" />{t(`cashClosing.outcome.${outcome}`)}</span>;
}

/** Two counted currencies, never merged. */
export function CashPair({ usd, fc }: { usd: number; fc: number }) {
  return <div className="amount-summary"><div><small>USD</small><strong>{formatUSD(usd)}</strong></div><div><small>FC</small><strong>{formatFC(fc)}</strong></div></div>;
}

/** Confirmation with an optional mandatory reason. Stays open if the action fails. */
export function ActionDialog({ title, children, confirm, danger = false, reasonLabel, noteLabel, busy, error, onClose, onConfirm, disabled = false }: {
  title: string;
  children: ReactNode;
  confirm: string;
  danger?: boolean;
  /** Set to ask for a reason (3 characters at least). */
  reasonLabel?: string;
  /** Set to offer a note that can stay empty. */
  noteLabel?: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [reason, setReason] = useState("");
  const close = () => { if (!busy) onClose(); };
  return (
    <Dialog label={title} onClose={close}>
      <form className="dialog-panel closing-dialog" onSubmit={(event) => { event.preventDefault(); if (!busy) onConfirm(reason.trim()); }} aria-busy={busy}>
        <header className="dialog-head">
          <h2 className="dialog-title">{title}</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={close} disabled={busy} aria-label={t("common.close")}><X aria-hidden="true" /></button>
        </header>
        <div className="dialog-body grid gap-4">
          {children}
          {reasonLabel && (
            <div className="field">
              <label className="field-label" htmlFor={id}>{reasonLabel} *</label>
              <textarea id={id} className="input" rows={3} maxLength={500} required minLength={3} value={reason} onChange={(event) => setReason(event.target.value)} />
            </div>
          )}
          {!reasonLabel && noteLabel && (
            <div className="field">
              <label className="field-label" htmlFor={id}>{noteLabel} {t("common.optional")}</label>
              <input id={id} className="input" maxLength={500} autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} />
            </div>
          )}
          {error && <div className="alert alert-danger" role="alert">{error}</div>}
        </div>
        <footer className="dialog-foot">
          <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>{t("common.cancel")}</button>
          <button type="submit" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} disabled={busy || disabled || Boolean(reasonLabel && reason.trim().length < 3)}>
            {busy && <RefreshCw className="animate-spin" aria-hidden="true" />}{confirm}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

/** The two amount boxes shared by every declaration, correction and adjustment. */
export function CashInputs({ usd, fc, onUSD, onFC, invalidUSD, invalidFC, disabled }: {
  usd: string; fc: string; onUSD: (value: string) => void; onFC: (value: string) => void; invalidUSD: boolean; invalidFC: boolean; disabled?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const box = (key: "usd" | "fc", value: string, onChange: (value: string) => void, invalid: boolean) => (
    <div className="field">
      <label className="field-label" htmlFor={`${id}-${key}`}>{t(`cashClosing.form.${key}`)} *</label>
      <input id={`${id}-${key}`} className="input closing-amount" type="text" inputMode={key === "usd" ? "decimal" : "numeric"} autoComplete="off" placeholder="0"
        value={value} onChange={(event) => onChange(event.target.value)} required disabled={disabled}
        aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-${key}-error` : undefined} />
      {invalid && <p id={`${id}-${key}-error`} className="field-error">{t(`cashClosing.form.${key}Invalid`)}</p>}
    </div>
  );
  return <div className="closing-inputs">{box("usd", usd, onUSD, invalidUSD)}{box("fc", fc, onFC, invalidFC)}</div>;
}
