import { useCallback, useEffect, useRef, useState } from "react";
import ReceiptScannerPage from "../components/ReceiptScannerPage";
import { useLiveRefresh } from "../lib/live";
import { request } from "../lib/request";
import ScanBoard, { type Board, type Stage } from "./ScanBoard";

/**
 * A scanning screen: the scanner, and the receipts it concerns. The lists
 * follow every scan of this screen at once, and those of the others within
 * seconds: a payment confirmed at the cash desk appears at the exit.
 */
export default function ScanControl({ mode }: { mode: "approve" | "verify" }) {
  const stage: Stage = mode === "approve" ? "payment" : "exit";
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [latest, setLatest] = useState<string>();
  const sequence = useRef(0);

  const load = useCallback(() => {
    const current = ++sequence.current;
    request<Board>("GET", `/sales/receipt/board/${stage}`)
      .then(({ data }) => { if (current === sequence.current) { setBoard(data); setError(""); } })
      .catch((reason: Error) => { if (current === sequence.current) setError(reason.message); });
  }, [stage]);
  useLiveRefresh(["sales"], load);
  useEffect(() => {
    load();
    const requests = sequence;
    return () => { requests.current += 1; }; // answers arriving later are ignored
  }, [load]);

  const scanned = useCallback((receiptNumber?: string) => { setLatest(receiptNumber); load(); }, [load]);
  return (
    <ReceiptScannerPage mode={mode} onScanned={scanned}>
      <ScanBoard stage={stage} board={board} error={error} latest={latest} onRetry={load} />
    </ReceiptScannerPage>
  );
}
