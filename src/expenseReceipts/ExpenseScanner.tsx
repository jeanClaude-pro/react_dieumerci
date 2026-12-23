import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { BrowserQRCodeReader, type IScannerControls } from "@zxing/browser";
import { Camera, CameraOff, CircleCheckBig, HandCoins, Loader2, OctagonX, ScanLine, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatDateTime, formatFC, formatUSD } from "../i18n/format";
import { createAttemptKey } from "../lib/attemptKey";
import { ApiError } from "../lib/request";
import { cameraReducer, INITIAL_CAMERA_STATE } from "../utils/cameraStateMachine";
import { createScannerCaptureBuffer } from "../utils/scannerCaptureBuffer";
import { isEditableTarget } from "../utils/scannerFocusGuard";
import { isScannerSubmitKey, sanitizeScannerValue } from "../utils/scannerInput";
import { expenseReceiptApi, type ScanAnswer } from "./api";

type Result = { ok: boolean; code: string; message: string } & ScanAnswer;

// Expense codes, and sale codes only to say that they do not belong here.
const PREFIXES = ["DEP:", "EDM1:"];
const TYPING_PAUSE_MS = 400;
// The trigger held too long, or the camera still in front of the paper.
const SAME_CODE_MS = 4000;

/**
 * Where the cashier supervisor scans the receipt of a validated EXPENSE while
 * handing the money over. One scan confirms; the server refuses any other.
 * Works with a USB scanner from anywhere on the page, or with the camera.
 */
export default function ExpenseScanner({ onPaid }: { onPaid: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [attempt] = useState(createAttemptKey);
  const [result, setResult] = useState<Result | null>(null);
  const [camera, dispatchCamera] = useReducer(cameraReducer, INITIAL_CAMERA_STATE);
  const sending = useRef(false);
  const last = useRef({ code: "", until: 0 });
  const input = useRef<HTMLInputElement>(null);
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
    try {
      const answer = await expenseReceiptApi.scan(code, attempt.for(code));
      attempt.done();
      last.current = { code, until: Date.now() + SAME_CODE_MS };
      if (!mounted.current) return;
      setResult({ ok: true, code: "PAID", message: t("expenseReceipt.scan.paid"), ...answer });
      onPaid();
    } catch (reason) {
      const error = reason as ApiError;
      const known = error.data as ScanAnswer | undefined;
      if (error.status >= 400 && error.status < 500) attempt.done();
      // Without an answer the same paper may be scanned again at once.
      last.current = error.code === "NETWORK" ? { code: "", until: 0 } : { code, until: Date.now() + SAME_CODE_MS };
      if (!mounted.current) return;
      setResult({ ok: false, code: error.code, message: error.code === "NETWORK" ? t("expenseReceipt.scan.network") : error.message, expense: known?.expense ?? null, paidAt: known?.paidAt, paidByName: known?.paidByName });
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [t, onPaid, attempt]);
  const confirmRef = useRef(confirm);
  useEffect(() => { confirmRef.current = confirm; }, [confirm]);

  // USB scanner: it types the code, then Enter, wherever the focus is —
  // except in a text field, or behind an open window.
  useEffect(() => {
    const buffer = createScannerCaptureBuffer(PREFIXES);
    let timer = 0;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('[aria-modal="true"]')) return;
      if (isEditableTarget(event.target as HTMLElement | null, input.current)) return;
      window.clearTimeout(timer);
      if (isScannerSubmitKey(event.key)) {
        const raw = buffer.handleSubmit();
        // One or two letters are somebody typing, not a receipt.
        if (!raw || raw.length < PREFIXES[0].length) return;
        event.preventDefault();
        void confirmRef.current(raw);
        return;
      }
      // Upper case: Caps Lock changes what the scanner types.
      if (event.key.length === 1) buffer.handleChar(event.key.toUpperCase());
      timer = window.setTimeout(() => buffer.reset(), TYPING_PAUSE_MS);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => { window.clearTimeout(timer); window.removeEventListener("keydown", onKeyDown, true); };
  }, []);

  useEffect(() => {
    mounted.current = true;
    const run = cameraRun;
    return () => {
      mounted.current = false;
      run.current += 1;
      try { controls.current?.stop(); } catch { /* already gone */ }
    };
  }, []);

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
    <section className="card expense-scanner" aria-labelledby="expense-scanner-title">
      <header className="expense-scanner-head">
        <span className="expense-scanner-icon" aria-hidden="true"><HandCoins /></span>
        <div>
          <h2 id="expense-scanner-title" className="section-title">{t("expenseReceipt.scan.title")}</h2>
          <p className="section-help">{t("expenseReceipt.scan.help")}</p>
        </div>
      </header>
      <div className="expense-scanner-body">
        <label className={`expense-scanner-ready ${busy ? "is-busy" : ""}`}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ScanLine aria-hidden="true" />}
          <span aria-live="polite">{t(busy ? "expenseReceipt.scan.checking" : "expenseReceipt.scan.ready")}</span>
          {/* Takes the focus for the USB scanner without opening a phone's keyboard. */}
          <input ref={input} readOnly value="" className="sr-only" aria-label={t("scanner.usbInput")} />
        </label>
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
            {result.paidAt && <p>{t("expenseReceipt.scan.paidBy", { name: result.paidByName, date: formatDateTime(result.paidAt) })}</p>}
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => setResult(null)} aria-label={t("common.closeMessage")}><X aria-hidden="true" /></button>
        </div>
      )}
    </section>
  );
}
