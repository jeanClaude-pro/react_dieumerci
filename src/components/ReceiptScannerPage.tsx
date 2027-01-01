import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { BrowserQRCodeReader, type IScannerControls } from "@zxing/browser";
import { Camera, CameraOff, CircleCheckBig, HandCoins, OctagonX, ReceiptText, ScanLine, TriangleAlert } from "lucide-react";
import { serverUrl } from "../utils/constants";
import { useAuth } from "../hooks/useAuth";
import { AUTH_TOKEN_KEY, SESSION_INVALIDATED_EVENT } from "../lib/sessionManager";
import {
  createScanDeduper,
  describeScanForLogging,
  isScannerSubmitKey,
  isValidReceiptToken,
  sanitizeScannerValue,
} from "../utils/scannerInput";
import { createScannerCaptureBuffer } from "../utils/scannerCaptureBuffer";
import { isEditableTarget } from "../utils/scannerFocusGuard";
import { createBoundedQueue } from "../utils/scannerQueue";
import { performReceiptScan, describeHttpErrorMessage } from "../utils/receiptScanClient";
import { canScanExpenses, canUseCamera } from "../utils/cameraAccess";
import ExpenseScanner, { type ExpenseScannerHandle } from "../expenseReceipts/ExpenseScanner";
import { cameraReducer, INITIAL_CAMERA_STATE } from "../utils/cameraStateMachine";
import { signalUse } from "../lib/idleSession";
import { useTranslation } from "react-i18next";
import { serverMessage } from "../i18n/serverMessages";
import { formatDateTime, formatUSD } from "../i18n/format";

type ScannerMode = "approve" | "verify";

interface ScanResult {
  code: string;
  message: string;
  detail?: string;
  receiptNumber?: string;
  amount?: number;
  approvedBy?: string | null;
  approvedAt?: string | null;
  exitVerified?: boolean;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  customer?: string;
  /** Destination of a transfer slip. */
  shopName?: string;
  items?: { name: string; quantity: number; unit?: string }[];
}

// Long enough to compare the goods with the list; a new scan replaces it at once.
const RESULT_DISPLAY_MS = 20_000;
// Shorter than any prefix: somebody typing, not a receipt.
const SHORTEST_SCAN = 5;
/** Papers of the caisse: expenses and entries, scanned by the cashier supervisor only. */
const EXPENSE_CODE = /^(DEP|ENT):/i;
/** A transfer slip (jean-server/utils/stockTransfers.js): "Contrôle sortie" only. */
const TRANSFER_CODE = /^TRF:/i;
const REFOCUS_DELAY_MS = 50;
const BLUR_RECOVERY_DELAY_MS = 120;
const BUFFER_INACTIVITY_MS = 400;
const CAMERA_DECODE_LOCK_MS = 750;

/**
 * "Validation paiement" (approve) and "Contrôle sortie" (verify). The USB
 * scanner is read once for the whole page. In "Validation paiement", the
 * cashier supervisor chooses between sales (selected on opening) and expenses.
 * Nobody else sees that choice, and the server refuses expense codes from
 * anybody else. A receipt of the other kind selects its own scan by itself.
 */
export default function ReceiptScannerPage({ mode }: { mode: ScannerMode }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  // Latest translator for the long-lived callbacks below (their dependency lists stay unchanged).
  const tRef = useRef(t);
  tRef.current = t;
  const isAdmin = canUseCamera(user?.role);
  const scansExpenses = mode === "approve" && canScanExpenses(user);
  const expenseRef = useRef<ExpenseScannerHandle>(null);
  const [kind, setKind] = useState<"sale" | "expense">("sale");
  const showsSale = !scansExpenses || kind === "sale";

  const [result, setResult] = useState<ScanResult | null>(null);
  const [processing, setProcessing] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [cameraMachine, dispatchCamera] = useReducer(cameraReducer, INITIAL_CAMERA_STATE);

  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);

  // Lifecycle/generation guard: bumped on mount, mode change, and unmount so
  // any async work started under a previous generation (an in-flight fetch,
  // a pending camera permission prompt, a queued item) can detect it is
  // stale and abandon itself instead of touching state or draining further.
  const generationRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const cameraGenerationRef = useRef(0);
  const cameraDecodeLockedRef = useRef(false);

  const processingRef = useRef(false);
  const queueRef = useRef(createBoundedQueue<string>());
  const deduperRef = useRef(createScanDeduper(2500));
  const captureBufferRef = useRef(createScannerCaptureBuffer(["EDM1:", "DEP:", "dep:", "ENT:", "ent:", "TRF:", "trf:"]));
  // Key of a scan still without an answer, kept for the same receipt scanned again.
  const unansweredRef = useRef<{ token: string; key: string } | null>(null);
  const resultBoxRef = useRef<HTMLElement>(null);
  const sessionInvalidRef = useRef(false);

  const bufferResetTimerRef = useRef<number | null>(null);
  const resultTimerRef = useRef<number | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const stopCameraRef = useRef<() => void>(() => {});

  const devLog = useCallback((step: string, detail?: string) => {
    if (!import.meta.env.DEV) return;
    console.debug(`[receipt-scan:${mode}] ${step}${detail ? ` — ${detail}` : ""}`);
  }, [mode]);

  const focusScanner = useCallback(() => {
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => {
      inputRef.current?.focus();
      focusTimerRef.current = null;
    }, REFOCUS_DELAY_MS);
  }, []);

  const clearBufferResetTimer = useCallback(() => {
    if (bufferResetTimerRef.current !== null) {
      window.clearTimeout(bufferResetTimerRef.current);
      bufferResetTimerRef.current = null;
    }
  }, []);

  const scheduleBufferReset = useCallback(() => {
    clearBufferResetTimer();
    bufferResetTimerRef.current = window.setTimeout(() => {
      captureBufferRef.current.reset();
      bufferResetTimerRef.current = null;
    }, BUFFER_INACTIVITY_MS);
  }, [clearBufferResetTimer]);

  // ---- Network / queue processing --------------------------------------

  const processOneToken = useCallback(async (scanned: string, myGeneration: number) => {
    const isTransfer = TRANSFER_CODE.test(scanned);
    const token = isTransfer ? scanned.toUpperCase() : scanned;
    if (isTransfer && mode === "approve") {
      if (generationRef.current === myGeneration) setResult({ code: "INVALID", message: tRef.current("scanner.transferSlip"), detail: tRef.current("scanner.transferSlipHelp") });
      return;
    }
    if (EXPENSE_CODE.test(token)) {
      if (expenseRef.current) {
        setKind("expense");
        setResult(null); // one answer on the screen: this receipt's
        await expenseRef.current.submit(token.toUpperCase()); // Caps Lock changes what a scanner types
        return;
      }
      if (generationRef.current === myGeneration) setResult({ code: "INVALID", message: tRef.current("scanner.expenseReceipt"), detail: tRef.current("scanner.expenseReceiptHelp") });
      return;
    }
    setKind("sale");
    expenseRef.current?.clear();
    if (!isTransfer && !isValidReceiptToken(token)) {
      devLog("qr format check failed");
      if (generationRef.current === myGeneration) setResult({ code: "INVALID", message: tRef.current("scanner.invalid") });
      return;
    }
    if (deduperRef.current.shouldSkip(token)) {
      devLog("duplicate scan skipped (dedup window)");
      return;
    }

    const authToken = localStorage.getItem(AUTH_TOKEN_KEY) || "";
    if (!authToken || sessionInvalidRef.current) {
      // Never fire a request with an empty/known-invalid bearer token —
      // just surface the expired state and let the global session handling
      // (already triggered) take over.
      deduperRef.current.release(token);
      if (generationRef.current === myGeneration) {
        setSessionExpired(true);
        setResult({ code: "AUTH_REQUIRED", message: tRef.current("scanner.sessionExpired") });
      }
      return;
    }

    if (generationRef.current !== myGeneration) return;
    setResult(null);
    devLog("api request started", `mode=${mode}`);

    if (unansweredRef.current?.token !== token) unansweredRef.current = { token, key: crypto.randomUUID() };
    const outcome = await performReceiptScan({
      scanKey: unansweredRef.current.key,
      serverUrl,
      mode,
      ...(isTransfer ? { path: "/stock-transfers/exit/scan" } : {}),
      token,
      authToken,
      signal: abortControllerRef.current?.signal,
    });

    if (generationRef.current !== myGeneration) {
      devLog("stale response discarded (generation changed)");
      return;
    }

    switch (outcome.kind) {
      case "timeout":
        devLog("request timed out");
        deduperRef.current.release(token);
        setResult({ code: "TIMEOUT", message: tRef.current("scanner.timeout") });
        return;
      case "aborted":
        devLog("request aborted (unmount/mode change/session invalidation)");
        deduperRef.current.release(token);
        return;
      case "network_error":
        devLog("network failure");
        deduperRef.current.release(token);
        setResult({ code: "ERROR", message: tRef.current("scanner.connectionError") });
        return;
      case "unauthorized": {
        devLog("401 received — stopping scanner");
        deduperRef.current.release(token);
        generationRef.current += 1; // invalidate this and any further queued work
        queueRef.current.clear();
        stopCameraRef.current();
        sessionInvalidRef.current = true;
        setSessionExpired(true);
        setResult({ code: "AUTH_REQUIRED", message: tRef.current("scanner.sessionExpired") });
        return;
      }
      default: {
        const data = outcome.data as Partial<ScanResult> & { code?: string; message?: string };
        const fallbackMessage =
          outcome.kind === "success" ? tRef.current("scanner.done") : serverMessage(describeHttpErrorMessage(outcome.status));
        const scanResult: ScanResult = {
          code: data.code || (outcome.kind === "success" ? "OK" : "ERROR"),
          message: serverMessage(data.message, fallbackMessage),
          detail: data.detail ? serverMessage(data.detail) : undefined,
          receiptNumber: data.receiptNumber,
          amount: data.amount,
          approvedBy: data.approvedBy,
          approvedAt: data.approvedAt,
          exitVerified: data.exitVerified,
          verifiedBy: data.verifiedBy,
          verifiedAt: data.verifiedAt,
          customer: data.customer,
          shopName: data.shopName,
          items: Array.isArray(data.items) ? data.items : undefined,
        };
        // A server error is no answer: the same receipt keeps its key.
        if (outcome.status < 500) unansweredRef.current = null;
        else deduperRef.current.release(token);
        devLog("business response", scanResult.code);
        setResult(scanResult);
      }
    }
  }, [devLog, mode]);

  // Iterative pump — deliberately a while-loop, not self-recursive calls, so
  // a burst of invalid/duplicate scans can never grow the JS call stack.
  const runPump = useCallback(async (myGeneration: number) => {
    if (processingRef.current) return;
    processingRef.current = true;
    setProcessing(true);
    try {
      let token: string | undefined;
      while (generationRef.current === myGeneration && (token = queueRef.current.shift()) !== undefined) {
        await processOneToken(token, myGeneration);
      }
    } finally {
      processingRef.current = false;
      if (generationRef.current === myGeneration) {
        setProcessing(false);
        focusScanner();
      }
    }
  }, [processOneToken, focusScanner]);

  const enqueueToken = useCallback((rawValue: string) => {
    if (sessionInvalidRef.current) return;
    const token = sanitizeScannerValue(rawValue);
    if (!token) return;
    devLog("buffer completed", describeScanForLogging(token));

    const accepted = queueRef.current.push(token);
    if (!accepted) {
      devLog("queue overflow — clearing backlog");
      queueRef.current.clear();
      setResult({ code: "QUEUE_OVERFLOW", message: tRef.current("scanner.queueFull") });
      focusScanner();
      return;
    }
    void runPump(generationRef.current);
  }, [devLog, focusScanner, runPump]);

  // ---- Camera lifecycle -----------------------------------------------

  const stopCamera = useCallback(() => {
    cameraGenerationRef.current += 1; // supersede any pending start
    dispatchCamera({ type: "STOP_REQUESTED" });
    try {
      controlsRef.current?.stop();
    } catch {
      // Stream/track may already be gone (device unplugged, permission
      // revoked) — stopping an already-dead stream must never throw up.
    }
    controlsRef.current = null;
    cameraDecodeLockedRef.current = false;
    dispatchCamera({ type: "STOPPED" });
    focusScanner();
  }, [focusScanner]);

  useEffect(() => {
    stopCameraRef.current = stopCamera;
  }, [stopCamera]);

  const attachTrackEndedWatcher = useCallback((myCameraGeneration: number) => {
    const stream = videoRef.current?.srcObject;
    if (!(stream instanceof MediaStream)) return;
    for (const track of stream.getTracks()) {
      track.addEventListener(
        "ended",
        () => {
          if (cameraGenerationRef.current !== myCameraGeneration) return;
          devLog("camera track ended unexpectedly");
          dispatchCamera({ type: "TRACK_ENDED" });
          controlsRef.current = null;
          focusScanner();
        },
        { once: true }
      );
    }
  }, [devLog, focusScanner]);

  const startCamera = useCallback(async () => {
    if (!isAdmin) return; // client-side mirror of the admin-only restriction; never starts for other roles even if invoked directly
    if (cameraMachine.state === "starting" || cameraMachine.state === "active") return;
    if (!navigator.mediaDevices?.getUserMedia || !videoRef.current) {
      dispatchCamera({ type: "START_FAILED", message: tRef.current("scanner.cameraUnsupported") });
      return;
    }

    dispatchCamera({ type: "START_REQUESTED" });
    const myCameraGeneration = ++cameraGenerationRef.current;
    const myGeneration = generationRef.current;

    try {
      const reader = new BrowserQRCodeReader();
      const controls = await reader.decodeFromVideoDevice(undefined, videoRef.current, (decoded) => {
        if (!decoded) return;
        if (cameraGenerationRef.current !== myCameraGeneration) return; // stale decode callback
        if (cameraDecodeLockedRef.current) return;
        cameraDecodeLockedRef.current = true;
        signalUse();
        enqueueToken(decoded.getText());
        window.setTimeout(() => {
          cameraDecodeLockedRef.current = false;
        }, CAMERA_DECODE_LOCK_MS);
      });

      if (cameraGenerationRef.current !== myCameraGeneration || generationRef.current !== myGeneration) {
        // Unmounted / mode changed / camera restarted while the permission
        // prompt was pending — discard this late-resolving control instead
        // of leaving an orphaned stream running in the background.
        devLog("discarding late camera start (stale generation)");
        try {
          controls.stop();
        } catch {
          /* already gone */
        }
        return;
      }

      controlsRef.current = controls;
      attachTrackEndedWatcher(myCameraGeneration);
      dispatchCamera({ type: "START_SUCCEEDED" });
      focusScanner();
    } catch (error) {
      if (cameraGenerationRef.current !== myCameraGeneration) return; // superseded — ignore
      const message =
        error instanceof Error && error.name === "NotAllowedError"
          ? tRef.current("scanner.cameraDenied")
          : tRef.current("scanner.cameraFailed");
      dispatchCamera({ type: "START_FAILED", message });
      focusScanner();
    }
  }, [isAdmin, cameraMachine.state, attachTrackEndedWatcher, devLog, focusScanner, enqueueToken]);

  // ---- Global keyboard-wedge capture -----------------------------------
  // Primary capture path: a page-wide keydown listener, so the physical
  // scanner works even if a button/body/result card currently has focus.
  // The visible input below is a secondary, focus-based affordance — the
  // same keydown events bubble up to window regardless of which of the two
  // is actually focused, so there is exactly one place tokens are parsed.

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (sessionInvalidRef.current) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      if (isEditableTarget(target, inputRef.current)) return;

      if (isScannerSubmitKey(event.key)) {
        // Only intercept Enter/Tab when a plausible scan is actually in
        // progress — otherwise let them behave normally (button activation,
        // tab-navigation between the input and the camera button).
        if (captureBufferRef.current.isEmpty()) return;
        const raw = captureBufferRef.current.handleSubmit();
        clearBufferResetTimer();
        if (!raw || raw.length < SHORTEST_SCAN) return;
        event.preventDefault();
        devLog("scanner event received", `key=${event.key}`);
        enqueueToken(raw);
        return;
      }

      if (event.key.length === 1) {
        captureBufferRef.current.handleChar(event.key);
        scheduleBufferReset();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [enqueueToken, devLog, clearBufferResetTimer, scheduleBufferReset]);

  // ---- Focus/lifecycle recovery -----------------------------------------

  useEffect(() => {
    const handleWindowFocus = () => {
      devLog("focus recovery: window focus regained");
      focusScanner();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        devLog("focus recovery: page visible again");
        focusScanner();
      }
    };
    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [focusScanner, devLog]);

  const handleInputBlur = useCallback(() => {
    // Delayed + conditional: only reclaim focus if it fell back to nothing
    // in particular (a stray click on empty space). If the operator
    // deliberately clicked a real control (e.g. the camera button), leave it
    // alone — that control's own handler restores scanner focus when done.
    window.setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body) {
        devLog("focus recovery: input blur (no other control claimed focus)");
        focusScanner();
      }
    }, BLUR_RECOVERY_DELAY_MS);
  }, [focusScanner, devLog]);

  // Session invalidation can originate from this page's own request, from
  // the token-expiry timer in AuthProvider, or from another tab — react to
  // all of them immediately rather than only the local 401 path.
  useEffect(() => {
    const handleInvalidated = () => {
      devLog("session invalidated (global event) — stopping scanner");
      sessionInvalidRef.current = true;
      generationRef.current += 1;
      queueRef.current.clear();
      stopCameraRef.current();
      setSessionExpired(true);
      setProcessing(false);
      setResult({ code: "AUTH_REQUIRED", message: tRef.current("scanner.sessionExpired") });
    };
    window.addEventListener(SESSION_INVALIDATED_EVENT, handleInvalidated);
    return () => window.removeEventListener(SESSION_INVALIDATED_EVENT, handleInvalidated);
  }, [devLog]);

  // Mount / mode-change / unmount: fresh generation each time, hard-stop
  // whatever the previous generation had in flight.
  useEffect(() => {
    generationRef.current += 1;
    const myGeneration = generationRef.current;
    devLog("scanner generation changed", `gen=${myGeneration}`);

    abortControllerRef.current = new AbortController();
    processingRef.current = false;
    queueRef.current.clear();
    deduperRef.current.reset();
    captureBufferRef.current.reset();
    sessionInvalidRef.current = false;
    setResult(null);
    setProcessing(false);
    setSessionExpired(false);
    focusScanner();

    const queue = queueRef.current;
    return () => {
      generationRef.current += 1; // invalidate this generation for any pending callbacks
      abortControllerRef.current?.abort();
      queue.clear();
      clearBufferResetTimer();
      if (resultTimerRef.current !== null) window.clearTimeout(resultTimerRef.current);
      if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
      stopCameraRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (!result) return;
    resultTimerRef.current = window.setTimeout(() => {
      setResult(null);
      focusScanner();
      resultTimerRef.current = null;
    }, RESULT_DISPLAY_MS);
    return () => {
      if (resultTimerRef.current !== null) {
        window.clearTimeout(resultTimerRef.current);
        resultTimerRef.current = null;
      }
    };
  }, [focusScanner, result]);

  // On a phone the answer could open outside the visible part of the page.
  useEffect(() => { if (result) resultBoxRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); }, [result]);

  // Green only when this very scan was accepted. A receipt already used is
  // never green: the same paper must not pay, or let goods out, twice.
  const tone = result?.code === "APPROVED" ? "ok" : ["PENDING", "ALREADY_APPROVED"].includes(result?.code || "") ? "warn" : "stop";
  const ResultIcon = tone === "ok" ? CircleCheckBig : tone === "warn" ? TriangleAlert : OctagonX;
  const instruction = !result ? "" : mode === "verify"
    ? ({ APPROVED: "scanner.exitAllowed", PENDING: "scanner.exitDenied", ALREADY_VERIFIED: "scanner.alreadyOut" } as Record<string, string>)[result.code]
    : ({ ALREADY_APPROVED: "scanner.alreadyPaid" } as Record<string, string>)[result.code];

  const choose = (next: "sale" | "expense") => {
    setKind(next);
    setResult(null);
    expenseRef.current?.clear();
  };

  const statusLabel = sessionExpired
    ? t("scanner.sessionExpired")
    : processing
      ? t("scanner.processing")
      : t("scanner.ready");
  const statusColor = sessionExpired ? "text-red-700" : processing ? "text-amber-700" : "text-blue-700";

  return (
    <div className="page page-narrow" onClick={focusScanner}>
      <div className="space-y-5">
        <header className="page-header">
          <div>
          <h1 className="page-title">
            {mode === "approve" ? t("scanner.approveTitle") : t("scanner.verifyTitle")}
          </h1>
          <p className="page-subtitle">
            {t(mode === "verify" ? "scanner.verifySubtitle" : scansExpenses ? "scanner.approveBothSubtitle" : "scanner.approveSubtitle")}
          </p>
          </div>
        </header>

        {scansExpenses && (
          <div className="segmented scan-choice" role="radiogroup" aria-label={t("scanner.choice")}>
            <button type="button" role="radio" aria-checked={kind === "sale"} disabled={processing} onClick={() => choose("sale")}><ReceiptText aria-hidden="true" />{t("scanner.saleReceipts")}</button>
            <button type="button" role="radio" aria-checked={kind === "expense"} disabled={processing} onClick={() => choose("expense")}><HandCoins aria-hidden="true" />{t("scanner.expenseReceipts")}</button>
          </div>
        )}

        <section hidden={!showsSale} className="card p-5 sm:p-6" aria-labelledby={scansExpenses ? "sale-scanner-title" : undefined}>
          {scansExpenses && <h2 id="sale-scanner-title" className="section-title mb-3">{t("scanner.saleTitle")}</h2>}
          <div className={`flex items-center gap-3 ${statusColor}`} aria-live="polite">
            <ScanLine className="h-6 w-6" aria-hidden="true" />
            <span className="text-lg font-semibold tracking-wide">{statusLabel}</span>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            {t("scanner.usbHint")} {t("scanner.eitherPaper")}
          </p>
          <input
            ref={inputRef}
            type="text"
            readOnly
            autoComplete="off"
            aria-label={t("scanner.usbInput")}
            className="mt-4 w-full rounded-lg border border-slate-300 px-4 py-3 font-mono text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
            placeholder="EDM1:…"
            onBlur={handleInputBlur}
          />
        </section>

        {result && (
          <section ref={resultBoxRef} className={`scan-result is-${tone}`} aria-live="assertive">
            <ResultIcon className="scan-result-icon" aria-hidden="true" />
            <div>
              <h2>{result.message}</h2>
              {instruction && <p className="scan-result-order">{t(instruction)}</p>}
              {result.detail && <p>{result.detail}</p>}
              <dl>
                {result.receiptNumber && <div><dt>{t("scanner.receipt")}</dt><dd className="mono">{result.receiptNumber}</dd></div>}
                {typeof result.amount === "number" && <div><dt>{t("sortie.amount")}</dt><dd className="num">{formatUSD(result.amount)}</dd></div>}
                {result.shopName && <div><dt>{t("scanner.shop")}</dt><dd>{result.shopName}</dd></div>}
                {result.customer && <div><dt>{t("scanner.customer")}</dt><dd>{result.customer}</dd></div>}
                {result.approvedBy && <div><dt>{t("scanner.confirmedBy")}</dt><dd>{result.approvedBy}{result.approvedAt && ` · ${formatDateTime(result.approvedAt)}`}</dd></div>}
                {result.verifiedBy && <div><dt>{t("scanner.verifiedBy")}</dt><dd>{result.verifiedBy}{result.verifiedAt && ` · ${formatDateTime(result.verifiedAt)}`}</dd></div>}
              </dl>
              {mode === "verify" && Boolean(result.items?.length) && (
                <div className="scan-result-items">
                  <h3>{t("scanner.goods")}</h3>
                  <ul>{result.items!.map((item, index) => <li key={index}><strong className="num">{item.quantity} {item.unit && item.unit !== "pcs" ? item.unit : "×"}</strong> {item.name}</li>)}</ul>
                </div>
              )}
            </div>
          </section>
        )}

        {isAdmin && (
          <section className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="section-title">{t("scanner.cameraTitle")}</h2>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  if (cameraMachine.state === "active" || cameraMachine.state === "starting") stopCamera();
                  else void startCamera();
                }}
                className={`btn ${cameraMachine.state === "active" ? "btn-secondary" : "btn-primary"}`}
              >
                {cameraMachine.state === "active" ? <CameraOff aria-hidden="true" /> : <Camera aria-hidden="true" />}
                {cameraMachine.state === "active" ? t("scanner.stop") : t("scanner.openCamera")}
              </button>
            </div>
            <video
              ref={videoRef}
              className={`${cameraMachine.state === "active" ? "mt-4 block" : "hidden"} max-h-[420px] w-full rounded-xl bg-black object-contain`}
              muted
              playsInline
            />
            {cameraMachine.error && <p className="mt-3 text-sm font-medium text-red-700">{cameraMachine.error}</p>}
          </section>
        )}

        {scansExpenses && <ExpenseScanner ref={expenseRef} hidden={showsSale} onAnswer={() => setKind("expense")} />}
      </div>
    </div>
  );
}
