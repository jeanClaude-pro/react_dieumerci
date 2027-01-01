import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { BrowserQRCodeReader, type IScannerControls } from "@zxing/browser";
import { Camera, CameraOff, ExternalLink, Loader2, ScanLine, ScanSearch, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { formatDateTime, formatFC, formatUSD } from "../../i18n/format";
import { signalUse } from "../../lib/idleSession";
import { request } from "../../lib/request";
import { cameraReducer, INITIAL_CAMERA_STATE } from "../../utils/cameraStateMachine";
import { entryCategoryLabel, entrySourceLabel, uiPaymentLabel } from "../../utils/entryLabels";
import { formatQuantity } from "../../utils/inventoryFormat";
import { sanitizeScannerValue } from "../../utils/scannerInput";
import { useAuth } from "../../hooks/useAuth";
import Dialog from "../ui/Dialog";

interface FoundReceipt {
  kind: "sale" | "entry" | "expense" | "transfer";
  id: string;
  number: string;
  date: string;
  businessDate: string;
  status: string;
  amountUSD?: number;
  enteredAmount?: number;
  enteredCurrency?: "USD" | "FC";
  person: string;
  phone?: string;
  paymentMethod?: string;
  recordedBy?: string;
  description?: string;
  source?: string;
  category?: string;
  items?: { name: string; quantity: number; unit?: string }[];
  paid?: boolean;
  out?: boolean;
  obsolete?: boolean;
}

const HISTORY = { sale: "/sales", entry: "/entryhistory", expense: "/sortiehistory" } as const;

function Found({ receipt, onOpen }: { receipt: FoundReceipt; onOpen: () => void }) {
  const { t } = useTranslation();
  const { kind } = receipt;
  const cancelled = ["voided", "corrected", "deleted", "rejected", "cancelled"].includes(receipt.status);
  const facts: [string, string | undefined][] = [
    [t("common.date"), formatDateTime(receipt.date)],
    [t(`receiptSearch.person.${kind}`), [receipt.person, receipt.phone].filter(Boolean).join(" · ")],
    [t("receiptPdf.payment"), receipt.paymentMethod && (kind === "sale" ? t(`payment.${receipt.paymentMethod}`, { defaultValue: receipt.paymentMethod }) : uiPaymentLabel(t, receipt.paymentMethod))],
    [t("receiptPdf.source"), receipt.source && entrySourceLabel(t, receipt.source)],
    [t("receiptPdf.category"), receipt.category && entryCategoryLabel(t, receipt.category)],
    [t(kind === "expense" ? "receiptPdf.reason" : "receiptPdf.description"), receipt.description],
    [t(kind === "expense" ? "receipt.validatedBy" : "receipt.recordedBy"), receipt.recordedBy],
  ];
  return (
    <section className="card" aria-labelledby="found-receipt" role="status">
      <header className="card-header">
        <div><h2 id="found-receipt" className="section-title">{t(`receiptSearch.kind.${kind}`)}</h2><p className="section-help mono">{receipt.number}</p></div>
        <div className="closing-badges">
          {cancelled && <span className="badge badge-danger">{t("receiptSearch.cancelled")}</span>}
          {receipt.paid && <span className="badge badge-success">{t(kind === "expense" ? "receiptSearch.handedOver" : kind === "entry" ? "entryReceipt.status.received" : "receiptSearch.paid")}</span>}
          {receipt.out && <span className="badge badge-info">{t("receiptSearch.out")}</span>}
        </div>
      </header>
      <div className="card-body grid gap-4">
        {receipt.obsolete && <p className="alert alert-warning">{t("receiptSearch.obsolete")}</p>}
        {receipt.amountUSD !== undefined && <p className="text-2xl font-bold num">{receipt.enteredCurrency === "FC" ? `${formatFC(receipt.enteredAmount)} (${formatUSD(receipt.amountUSD)})` : formatUSD(receipt.enteredAmount ?? receipt.amountUSD)}</p>}
        <dl className="debt-list">{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {receipt.items && receipt.items.length > 0 && <ul className="grid gap-1 text-sm">{receipt.items.map((item, index) => <li key={index} className="flex justify-between gap-3"><span>{item.name}</span><strong className="num">{formatQuantity(item.quantity)} {item.unit ?? ""}</strong></li>)}</ul>}
        {kind !== "transfer" && <Link className="btn btn-primary btn-block" onClick={onOpen} to={`${HISTORY[kind]}?${new URLSearchParams({ date: receipt.businessDate, search: receipt.number })}`}><ExternalLink aria-hidden="true" />{t("receiptSearch.open")}</Link>}
      </div>
    </section>
  );
}

/**
 * Finds a receipt with the phone's camera, or by its number. Administrators
 * only (the server refuses anybody else), and it changes nothing: scanning here
 * never approves a payment nor uses up a receipt.
 */
export default function ReceiptFinder({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<FoundReceipt | null>(null);
  const [camera, dispatch] = useReducer(cameraReducer, INITIAL_CAMERA_STATE);
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<IScannerControls | null>(null);
  const run = useRef(0);
  const sequence = useRef(0);

  const stop = useCallback(() => {
    run.current += 1; // a start still waiting for permission is abandoned
    dispatch({ type: "STOP_REQUESTED" });
    try { controls.current?.stop(); } catch { /* already gone */ }
    controls.current = null;
    dispatch({ type: "STOPPED" });
  }, []);
  useEffect(() => () => { run.current += 1; sequence.current += 1; try { controls.current?.stop(); } catch { /* already gone */ } }, []);

  const find = async (raw: string) => {
    const token = sanitizeScannerValue(raw);
    if (!token) return;
    const current = ++sequence.current;
    setBusy(true);
    setError("");
    setReceipt(null);
    try {
      const { data } = await request<{ receipt: FoundReceipt }>("POST", "/receipts/lookup", { token });
      if (current === sequence.current) setReceipt(data.receipt);
    } catch (reason) {
      if (current === sequence.current) setError((reason as Error).message);
    } finally {
      if (current === sequence.current) setBusy(false);
    }
  };

  const start = async () => {
    setError("");
    setReceipt(null);
    dispatch({ type: "START_REQUESTED" });
    if (!navigator.mediaDevices?.getUserMedia || !video.current) return dispatch({ type: "START_FAILED", message: t("scanner.cameraUnsupported") });
    const mine = ++run.current;
    try {
      const started = await new BrowserQRCodeReader().decodeFromConstraints({ video: { facingMode: { ideal: "environment" } } }, video.current, (decoded) => {
        if (!decoded || run.current !== mine) return;
        stop();
        signalUse();
        void find(decoded.getText());
      });
      if (run.current !== mine) { try { started.stop(); } catch { /* already gone */ } return; }
      controls.current = started;
      dispatch({ type: "START_SUCCEEDED" });
    } catch (reason) {
      if (run.current === mine) dispatch({ type: "START_FAILED", message: t(reason instanceof Error && reason.name === "NotAllowedError" ? "scanner.cameraDenied" : "scanner.cameraFailed") });
    }
  };

  const active = camera.state === "active" || camera.state === "starting";
  return (
    <Dialog label={t("receiptSearch.title")} onClose={onClose}>
      <div className="dialog-panel max-w-lg receipt-finder">
        <header className="dialog-head">
          <div><h2 className="dialog-title"><ScanSearch aria-hidden="true" />{t("receiptSearch.title")}</h2><p className="dialog-subtitle">{t("receiptSearch.subtitle")}</p></div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label={t("common.close")}><X aria-hidden="true" /></button>
        </header>
        <div className="dialog-body grid gap-4">
          <button type="button" className={`btn btn-lg btn-block ${active || receipt ? "btn-secondary" : "btn-primary"}`} onClick={() => (active ? stop() : void start())} disabled={busy}>
            {active ? <CameraOff aria-hidden="true" /> : <Camera aria-hidden="true" />}{t(active ? "scanner.stop" : "receiptSearch.scan")}
          </button>
          <video ref={video} className={active ? "w-full rounded-xl bg-black object-cover max-h-80" : "hidden"} muted playsInline />
          {camera.error && <p className="alert alert-danger" role="alert">{camera.error}</p>}
          <form className="flex gap-2 items-end" onSubmit={(event) => { event.preventDefault(); void find(text); }}>
            <label className="field flex-1 min-w-0"><span className="field-label">{t("receiptSearch.number")}</span>
              <input className="input" value={text} onChange={(event) => setText(event.target.value)} maxLength={100} autoComplete="off" autoCapitalize="characters" spellCheck={false} /></label>
            <button type="submit" className="btn btn-secondary" disabled={busy || !text.trim()}>{busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}{t("receiptSearch.find")}</button>
          </form>
          {error && <p className="alert alert-danger" role="alert">{error}</p>}
          {receipt ? <Found receipt={receipt} onOpen={onClose} /> : <p className="field-hint">{t("receiptSearch.readOnly")}</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** First among the search options of every page that lists receipts. Administrators only. */
export function ReceiptScanButton() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (user?.role !== "admin") return null;
  return <>
    <button type="button" className="btn btn-primary receipt-scan" onClick={() => setOpen(true)}><ScanLine aria-hidden="true" />{t("receiptSearch.scan")}</button>
    {open && <ReceiptFinder onClose={() => setOpen(false)} />}
  </>;
}
