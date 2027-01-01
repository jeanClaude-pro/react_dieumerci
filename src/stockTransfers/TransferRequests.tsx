import PeriodPicker from "../components/inventory/PeriodPicker";
import ExportButtons from "../exports/ExportButtons";
import { fetchAllRows, type TableReport } from "../exports/tableReport";
import { initialPeriodSelection, usePeriodRange } from "../hooks/usePeriodRange";
import { describePeriod } from "../utils/dashboardPeriod";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Ban, Check, CheckCircle2, ClipboardList, Clock3, PackageCheck, PackageOpen, Printer, Send, Store, X, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import Pager from "../components/inventory/Pager";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States";
import { formatDateTime, formatStamp } from "../i18n/format";
import { formatQuantity } from "../utils/inventoryFormat";
import PrintStatus from "../components/printing/PrintStatus";
import { transferPdf } from "../printing/receiptPdf";
import { createReferenceQr, createTransferQr } from "../printing/receiptQr";
import { loadShop } from "../printing/shop";
import { useReceiptPdf } from "../printing/useReceiptPdf";
import { buildTransferDocument } from "../printing/transferDocument";
import { usePrintJob } from "../printing/usePrintJob";
import { transferApi, type Transfer, type TransferExit, type TransferList, type TransferStatus } from "./api";

const STATUS = {
  pending: ["badge-warning", Clock3], approved: ["badge-success", CheckCircle2], rejected: ["badge-danger", XCircle], cancelled: ["", Ban],
} as const;

function StatusBadge({ status }: { status: TransferStatus }) {
  const { t } = useTranslation();
  const [tone, Icon] = STATUS[status];
  return <span className={`badge ${tone}`}><Icon className="w-3.5 h-3.5" aria-hidden="true" />{t(`transfers.status.${status}`)}</span>;
}

const EXIT = { to_print: ["badge-warning", Printer], printed: ["badge-info", PackageOpen], out: ["badge-success", PackageCheck] } as const;

function ExitBadge({ status }: { status: TransferExit["status"] }) {
  const { t } = useTranslation();
  const [tone, Icon] = EXIT[status];
  return <span className={`badge ${tone}`}><Icon className="w-3.5 h-3.5" aria-hidden="true" />{t(`transfers.exit.${status}`)}</span>;
}

function TransferCard({ transfer, isAdmin, focused, busy, error, onDecide, onPrint, onSend }: {
  transfer: Transfer;
  isAdmin: boolean;
  focused: boolean;
  busy: boolean;
  error: string;
  onDecide: (decision: "approved" | "rejected", note: string) => void;
  onPrint: () => void;
  onSend: () => void;
}) {
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (focused) ref.current?.scrollIntoView?.({ block: "start" }); }, [focused]);
  const pending = transfer.status === "pending";
  const { exit } = transfer;
  const short = isAdmin && pending && transfer.items.some((item) => item.quantity > (item.currentStock ?? 0));
  return (
    <article ref={ref} className={`transfer-card ${focused ? "is-focused" : ""}`} aria-label={`${transfer.number} — ${transfer.shopName}`}>
      <header>
        <div><h3><Store aria-hidden="true" />{transfer.shopName}</h3>
          <p>{transfer.number} · {t("transfers.askedBy", { name: transfer.requestedByName, at: formatDateTime(transfer.requestedAt) })}</p></div>
        <div className="transfer-badges"><StatusBadge status={transfer.status} />{exit && <ExitBadge status={exit.status} />}</div>
      </header>
      <table className="closing-table">
        <thead><tr><th scope="col">{t("transfers.col.product")}</th><th scope="col" className="num">{t("transfers.col.quantity")}</th>
          {isAdmin && (pending || transfer.status === "approved") && <th scope="col" className="num">{t(pending ? "transfers.col.stockAfter" : "transfers.col.stock")}</th>}</tr></thead>
        <tbody>{transfer.items.map((item) => {
          const missing = isAdmin && pending && item.quantity > (item.currentStock ?? 0);
          return <tr key={item.product} className={missing ? "is-missing" : ""}>
            <th scope="row">{item.name}</th>
            <td className="num">{formatQuantity(item.quantity)} {item.unit}</td>
            {isAdmin && pending && <td className="num">{missing ? t("transfers.onlyLeft", { quantity: formatQuantity(item.currentStock ?? 0) }) : `${formatQuantity(item.currentStock)} → ${formatQuantity((item.currentStock ?? 0) - item.quantity)}`}</td>}
            {isAdmin && transfer.status === "approved" && <td className="num">{formatQuantity(item.stockBefore)} → {formatQuantity(item.stockAfter)}</td>}
          </tr>;
        })}</tbody>
      </table>
      {transfer.note && <p className="closing-note">“{transfer.note}”</p>}
      {!pending && transfer.reviewedByName && <p className="transfer-review">{t(`transfers.reviewed.${transfer.status}`, { name: transfer.reviewedByName, at: formatDateTime(transfer.reviewedAt) })}{transfer.reviewNote && <em> “{transfer.reviewNote}”</em>}</p>}
      {exit?.status === "out" && <p className="transfer-review">{t("transfers.exit.outBy", { name: exit.outByName, at: formatDateTime(exit.outAt) })}</p>}
      {exit?.status === "printed" && <p className="transfer-review">{t("transfers.exit.printedBy", { name: exit.printedByName, at: formatDateTime(exit.printedAt) })}</p>}
      {short && <p className="alert alert-warning"><AlertTriangle aria-hidden="true" /><span>{t("transfers.shortAdmin")}</span></p>}
      {error && <div className="alert alert-danger" role="alert"><AlertTriangle aria-hidden="true" /><span>{error}</span></div>}
      {pending && isAdmin && <>
        <label className="field"><span className="field-label">{t("transfers.reviewNote")} <span className="opt">{t("common.optional")}</span></span>
          <input className="input" type="text" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} autoComplete="off" disabled={busy} /></label>
        <footer>
          <button type="button" className="btn btn-danger-soft" disabled={busy} onClick={() => onDecide("rejected", note.trim())}><X aria-hidden="true" />{t("transfers.reject")}</button>
          <button type="button" className="btn btn-primary" disabled={busy || short} onClick={() => onDecide("approved", note.trim())}><Check aria-hidden="true" />{t("transfers.approve")}</button>
        </footer>
      </>}
      {pending && !isAdmin && <p className="field-hint">{t("transfers.waiting.body")}</p>}
      {exit && exit.status !== "out" && <>
        <p className="field-hint">{t("transfers.exit.explain")}</p>
        <footer><button type="button" className={`btn ${exit.status === "to_print" ? "btn-primary" : "btn-secondary"}`} disabled={busy} onClick={onPrint}><Printer aria-hidden="true" />{t(exit.status === "to_print" ? "transfers.exit.print" : "transfers.exit.printAgain")}</button></footer>
      </>}
      {transfer.status === "approved" && <footer><button type="button" className="btn btn-secondary" disabled={busy} onClick={onSend}><Send aria-hidden="true" />{t("receiptPdf.send")}</button></footer>}
    </article>
  );
}

type Filter = "pending" | "to_control" | "";

/** Every request for an administrator, their own for the stock manager. */
export default function TransferRequests({ isAdmin, focused, version, onChanged }: { isAdmin: boolean; focused: string | null; version: number; onChanged: (stockMoved: boolean) => void }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Filter>(isAdmin && !focused ? "pending" : "");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<TransferList | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ id: string; message: string } | null>(null);
  const sequence = useRef(0);
  const { state: printState, busy: printing, run } = usePrintJob();
  const pdf = useReceiptPdf();

  // "Toutes" is a history: it opens on the current day. What waits is always shown in full.
  const [selection, setSelection] = useState(() => initialPeriodSelection(focused ? "all" : "day"));
  const range = usePeriodRange(selection);
  const dated = status === "";
  const period = useCallback((): Record<string, string> => (dated && isAdmin && range && selection.unit !== "all" ? { from: range.from, to: range.to } : {}), [dated, isAdmin, range, selection.unit]);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const next = await transferApi.list({ page: String(page), limit: "10", ...period(), ...(status ? { status } : {}) });
      if (current === sequence.current) { setList(next); setError(""); }
    } catch (reason) {
      if (current === sequence.current) setError((reason as Error).message);
    }
  }, [page, status, period]);
  useEffect(() => { void load(); }, [load, version]);

  const act = async (transfer: Transfer, work: () => Promise<Transfer>, done: string, stockMoved: boolean) => {
    if (busyId) return;
    setBusyId(transfer._id);
    setRefusal(null);
    try {
      const saved = await work();
      // Decided: at once shown so, without buttons, before the list is read again.
      setList((current) => current && { ...current, data: status ? current.data.filter((row) => row._id !== saved._id) : current.data.map((row) => (row._id === saved._id ? saved : row)) });
      toast.success(done);
      onChanged(stockMoved);
      // Confirmed: next comes its slip, under "À contrôler".
      if (saved.status === "approved") filter("to_control");
    } catch (reason) {
      setRefusal({ id: transfer._id, message: (reason as Error).message });
      void load(); // decided elsewhere, or the stock moved: show it as it is now
    } finally {
      setBusyId(null);
    }
  };

  /** The server gives the code and journals every copy. */
  const print = (transfer: Transfer) => run(`transfer:${transfer._id}`, async () => {
    const [{ data: printed, code }, shop] = await Promise.all([
      transferApi.slip(transfer._id),
      loadShop(),
    ]);
    setList((current) => current && { ...current, data: current.data.map((row) => (row._id === printed._id ? { ...row, exit: printed.exit } : row)) });
    return buildTransferDocument(t, shop, printed, await createTransferQr(code));
  });

  /** A copy to send: only the printed slip lets the goods out. */
  const sendPdf = (transfer: Transfer) => pdf.send(async () => {
    const [shop, qr] = await Promise.all([loadShop(), createReferenceQr(transfer.number)]);
    return transferPdf(t, shop, transfer, qr);
  });

  const exportTransfers = async (): Promise<TableReport> => {
    const params = new URLSearchParams({ ...period(), ...(status ? { status } : {}) });
    const { rows } = await fetchAllRows<Transfer, TransferList>("/stock-transfers", params, (answer) => ({ rows: answer.data, hasNextPage: answer.pagination.hasNextPage }));
    return {
      name: "transferts", title: t("transfers.title"), subtitle: dated && isAdmin && range ? describePeriod(range) : t(status === "pending" ? "transfers.filter.pending" : status ? "transfers.filter.toControl" : "transfers.filter.all"),
      columns: [
        { label: t("common.date"), width: 20 }, { label: t("exports.col.number"), width: 22 }, { label: t("scanner.shop"), width: 22 }, { label: t("exports.col.items"), width: 46 },
        { label: t("transfers.slip.requestedBy"), width: 18 }, { label: t("common.status"), width: 16 },
      ],
      rows: rows.map((row) => [formatStamp(row.requestedAt), row.number, row.shopName, row.items.map((item) => `${item.quantity} x ${item.name}`).join(", "), row.requestedByName, t(`transfers.status.${row.status}`)]),
    };
  };
  const filter = (value: Filter) => { setPage(1); setList(null); setStatus(value); };
  return (
    <div className="grid gap-3">
      {isAdmin && <div className="segmented segmented-sm" role="radiogroup" aria-label={t("common.status")}>
        <button type="button" role="radio" aria-checked={status === "pending"} onClick={() => filter("pending")}>{t("transfers.filter.pending")}</button>
        <button type="button" role="radio" aria-checked={status === "to_control"} onClick={() => filter("to_control")}>{t("transfers.filter.toControl")}{Boolean(list?.toControlCount) && <span className="transfer-count">{list!.toControlCount}</span>}</button>
        <button type="button" role="radio" aria-checked={status === ""} onClick={() => filter("")}>{t("transfers.filter.all")}</button>
      </div>}
      <div className="module-tools">
        {isAdmin && dated && <PeriodPicker all value={selection} onChange={(next) => { setPage(1); setSelection(next); }} range={range} />}
        <ExportButtons disabled={!list} prepare={exportTransfers} />
      </div>
      <PrintStatus state={printState} />
      {error && !list ? <ErrorState action={<button type="button" className="btn btn-primary" onClick={() => void load()}>{t("common.retry")}</button>}>{error}</ErrorState>
        : !list ? <LoadingState />
        : list.data.length === 0 ? <EmptyState title={t(status === "pending" ? "transfers.emptyPending" : status ? "transfers.emptyToControl" : "transfers.empty")} icon={<ClipboardList aria-hidden="true" />} />
        : list.data.map((transfer) => (
          <TransferCard key={transfer._id} transfer={transfer} isAdmin={isAdmin} focused={focused === transfer._id} busy={busyId !== null || printing || pdf.busy} error={refusal?.id === transfer._id ? refusal.message : ""}
            onDecide={(decision, note) => void act(transfer, () => transferApi.decide(transfer._id, decision, note), t(`transfers.done.${decision}`), decision === "approved")}
            onPrint={() => void print(transfer)} onSend={() => void sendPdf(transfer)} />
        ))}
      {list && list.pagination.totalPages > 1 && <Pager pagination={list.pagination} onPage={setPage} />}
    </div>
  );
}
