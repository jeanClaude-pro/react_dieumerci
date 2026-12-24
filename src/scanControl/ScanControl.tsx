import { useCallback, useEffect, useRef, useState } from "react";
import ReceiptScannerPage from "../components/ReceiptScannerPage";
import { useLiveRefresh } from "../lib/live";
import { request } from "../lib/request";
import ScanBoard, { type Board } from "./ScanBoard";

/**
 * "Contrôle sortie": the scanner, and the receipts it concerns. The lists
 * follow every scan of this screen at once, and a payment confirmed at the
 * cash desk within seconds. "Validation paiement" shows the scanners alone.
 */
export default function ExitControl() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [latest, setLatest] = useState<string>();
  const sequence = useRef(0);

  const load = useCallback(() => {
    const current = ++sequence.current;
    request<Board>("GET", "/sales/receipt/board/exit")
      .then(({ data }) => { if (current === sequence.current) { setBoard(data); setError(""); } })
      .catch((reason: Error) => { if (current === sequence.current) setError(reason.message); });
  }, []);
  useLiveRefresh(["sales"], load);
  useEffect(() => {
    load();
    const requests = sequence;
    return () => { requests.current += 1; }; // answers arriving later are ignored
  }, [load]);

  const scanned = useCallback((receiptNumber?: string) => { setLatest(receiptNumber); load(); }, [load]);
  return (
    <ReceiptScannerPage mode="verify" onScanned={scanned}>
      <ScanBoard board={board} error={error} latest={latest} onRetry={load} />
    </ReceiptScannerPage>
  );
}
