import { useCallback, useEffect, useImperativeHandle, useReducer, useRef, useState, type Ref } from "react";
import { BrowserQRCodeReader, type IScannerControls } from "@zxing/browser";
import { Camera, CameraOff, CircleCheckBig, HandCoins, Loader2, OctagonX, ScanLine, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatDateTime, formatFC, formatUSD } from "../i18n/format";
import { createAttemptKey } from "../lib/attemptKey";
import { signalUse } from "../lib/idleSession";
import { ApiError } from "../lib/request";
import { cameraReducer, INITIAL_CAMERA_STATE } from "../utils/cameraStateMachine";
import { sanitizeScannerValue } from "../utils/scannerInput";
import { entryCategoryLabel, entrySourceLabel } from "../utils/entryLabels";
import { entryAsScanned, expenseReceiptApi, scanEntry, type ScanAnswer } from "./api";

type Result = { ok: boolean; code: string; message: string; entry: boolean } & ScanAnswer;

/** Cash in (jean-server/utils/entryReceipts.js); everything else is an expense. */
const ENTRY_CODE = /^ENT:/i;

/** What the page's single USB capture needs (ReceiptScannerPage). */
export interface ExpenseScannerHandle {
  submit: (code: string) => Promise<void>;
  /** Closes the camera and the answer. */
  clear: () => void;
}

// The trigger held too long, or the camera still in front of the paper.
const SAME_CODE_MS = 4000;

/**
 * Where the cashier supervisor scans the receipts of the caisse: an EXPENSE while
 * handing the money over, an ENTRY once its money is received. The code tells
 * which. One scan confirms; the server refuses any other.
 * Part of "Validation paiement": the page reads the USB scanner once and sends
 * the expense codes here. The camera belongs to this section.
 */
export default function ExpenseScanner({ ref, hidden = false, onAnswer }: { ref?: Ref<ExpenseScannerHandle>; hidden?: boolean; onAnswer?: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [attempt] = useState(createAttemptKey);
  const [result, setResult] = useState<Result | null>(null);
  const [camera, dispatchCamera] = useReducer(cameraReducer, INITIAL_CAMERA_STATE);
  const sending = useRef(false);
  const last = useRef({ code: "", until: 0 });
  const video = useRef<HTMLVideoElement>(null);
  const answerBox = useRef<HTMLDivElement>(null);
  const controls = useRef<IScannerControls | null>(null);
  const cameraRun = useRef(0);
  const mounted = useRef(true);

  const stopCamera = useCallback(() => {
    cameraRun.current += 1; // a start still waiting for permission is abandoned
    dispatchCamera({ type: "STOP_REQUESTED" });
    try { controls.current?.stop(); } catch { /* already gone */ }
    controls.current = null;
    dispatchCamera({ type: "STOPPED" });
  }, []);

  const confirm = useCallback(async (raw: string) => {
    const code = sanitizeScannerValue(raw);
    if (!code || sending.current || (code === last.current.code && Date.now() < last.current.until)) return;
    sending.current = true;
    setBusy(true);
    setResult(null);
    const entry = ENTRY_CODE.test(code);
    const read = (answer: Parameters<typeof entryAsScanned>[0]) => entryAsScanned(answer, (one) => `${entrySourceLabel(t, one.source)} · ${entryCategoryLabel(t, one.category)}`);
    try {
      const answer = entry ? read(await scanEntry(code, attempt.for(code))) : await expenseReceiptApi.scan(code, attempt.for(code));
      attempt.done();
      last.current = { code, until: Date.now() + SAME_CODE_MS };
      if (!mounted.current) return;
      setResult({ ok: true, entry, code: "PAID", message: t(entry ? "entryReceipt.scan.received" : "expenseReceipt.scan.paid"), ...answer });
    } catch (reason) {
      const error = reason as ApiError;
      const known = (error.data && entry ? read(error.data as Parameters<typeof entryAsScanned>[0]) : error.data) as ScanAnswer | undefined;
      if (error.status >= 400 && error.status < 500) attempt.done();
      // Without an answer the same paper may be scanned again at once.
      last.current = error.code === "NETWORK" ? { code: "", until: 0 } : { code, until: Date.now() + SAME_CODE_MS };
      if (!mounted.current) return;
      setResult({ ok: false, entry, code: error.code, message: error.code === "NETWORK" ? t("expenseReceipt.scan.network") : error.message, expense: known?.expense ?? null, paidAt: known?.paidAt, paidByName: known?.paidByName });
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [t, attempt]);
  const confirmRef = useRef(confirm);
  useEffect(() => { confirmRef.current = confirm; }, [confirm]);

  useImperativeHandle(ref, () => ({ submit: (code) => confirmRef.current(code), clear: () => { stopCamera(); setResult(null); } }), [stopCamera]);

  useEffect(() => {
    mounted.current = true;
    const run = cameraRun;
    return () => {
      mounted.current = false;
      run.current += 1;
      try { controls.current?.stop(); } catch { /* already gone */ }
    };
  }, []);

  // An answer is always shown, even if the other scan was chosen meanwhile.
  const onAnswerRef = useRef(onAnswer);
  useEffect(() => { onAnswerRef.current = onAnswer; }, [onAnswer]);
  useEffect(() => { if (result) onAnswerRef.current?.(); }, [result]);

  // On a phone the answer would open below the visible part of the page.
  useEffect(() => { if (result) answerBox.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); }, [result]);

  const startCamera = async () => {
    if (camera.state === "starting" || camera.state === "active") return;
    if (!navigator.mediaDevices?.getUserMedia || !video.current) {
      dispatchCamera({ type: "START_REQUESTED" });
      dispatchCamera({ type: "START_FAILED", message: t("scanner.cameraUnsupported") });
      return;
    }
    setResult(null);
    dispatchCamera({ type: "START_REQUESTED" });
    const run = ++cameraRun.current;
    try {
      const started = await new BrowserQRCodeReader().decodeFromConstraints({ video: { facingMode: { ideal: "environment" } } }, video.current, (decoded) => {
        if (!decoded || cameraRun.current !== run) return;
        // One receipt at a time: read, close the camera, show the answer.
        stopCamera();
        signalUse();
        void confirmRef.current(decoded.getText());
      });
      if (cameraRun.current !== run) { try { started.stop(); } catch { /* already gone */ } return; }
      controls.current = started;
      dispatchCamera({ type: "START_SUCCEEDED" });
    } catch (error) {
      if (cameraRun.current !== run) return;
      dispatchCamera({ type: "START_FAILED", message: t(error instanceof Error && error.name === "NotAllowedError" ? "scanner.cameraDenied" : "scanner.cameraFailed") });
    }
  };

  const active = camera.state === "active" || camera.state === "starting";
  const expense = result?.expense;
  return (
    <section hidden={hidden} className="card expense-scanner" aria-labelledby="expense-scanner-title">
      <header className="expense-scanner-head">
        <span className="expense-scanner-icon" aria-hidden="true"><HandCoins /></span>
        <div>
          <h2 id="expense-scanner-title" className="section-title">{t("expenseReceipt.scan.title")}</h2>
          <p className="section-help">{t("expenseReceipt.scan.help")}</p>
        </div>
      </header>
      <div className="expense-scanner-body">
        <div className={`expense-scanner-ready ${busy ? "is-busy" : ""}`}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ScanLine aria-hidden="true" />}
          <span aria-live="polite">{t(busy ? "expenseReceipt.scan.checking" : "expenseReceipt.scan.ready")}</span>
        </div>
        <button type="button" className={`btn btn-lg ${active ? "btn-secondary" : "btn-primary"}`} onClick={() => (active ? stopCamera() : void startCamera())} disabled={busy}>
          {active ? <CameraOff aria-hidden="true" /> : <Camera aria-hidden="true" />}{t(active ? "scanner.stop" : "expenseReceipt.scan.camera")}
        </button>
      </div>
      <video ref={video} className={active ? "expense-scanner-video" : "hidden"} muted playsInline />
      {camera.error && <p className="alert alert-danger mx-5 mb-4" role="alert">{camera.error}</p>}
      {result && (
        <div ref={answerBox} className={`expense-scan-result ${result.ok ? "is-ok" : "is-refused"}`} role={result.ok ? "status" : "alert"}>
          {result.ok ? <CircleCheckBig aria-hidden="true" /> : <OctagonX aria-hidden="true" />}
          <div>
            <h3>{result.message}</h3>
            {expense && <>
              <p className="expense-scan-amount num">{expense.enteredCurrency === "FC" ? formatFC(expense.enteredAmount ?? 0) : formatUSD(expense.enteredAmount ?? expense.amount)}</p>
              <p><strong>{expense.recipientName}</strong> · {expense.recipientPhone}</p>
              <p>{expense.reason}</p>
              <p className="mono">{expense.expenseId}</p>
            </>}
            {result.paidAt && <p>{t(result.entry ? "entryReceipt.scan.receivedBy" : "expenseReceipt.scan.paidBy", { name: result.paidByName, date: formatDateTime(result.paidAt) })}</p>}
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => setResult(null)} aria-label={t("common.closeMessage")}><X aria-hidden="true" /></button>
        </div>
      )}
    </section>
  );
}
