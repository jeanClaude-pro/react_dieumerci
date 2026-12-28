import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Ban, Check, CheckCircle2, ClipboardList, Clock3, Store, X, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import Pager from "../components/inventory/Pager";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States";
import { formatDateTime } from "../i18n/format";
import { formatQuantity } from "../utils/inventoryFormat";
import { transferApi, type Transfer, type TransferList, type TransferStatus } from "./api";

const STATUS = {
  pending: ["badge-warning", Clock3], approved: ["badge-success", CheckCircle2], rejected: ["badge-danger", XCircle], cancelled: ["", Ban],
} as const;

function StatusBadge({ status }: { status: TransferStatus }) {
  const { t } = useTranslation();
  const [tone, Icon] = STATUS[status];
  return <span className={`badge ${tone}`}><Icon className="w-3.5 h-3.5" aria-hidden="true" />{t(`transfers.status.${status}`)}</span>;
}

function TransferCard({ transfer, isAdmin, focused, busy, error, onDecide, onCancel }: {
  transfer: Transfer;
  isAdmin: boolean;
  focused: boolean;
  busy: boolean;
  error: string;
  onDecide: (decision: "approved" | "rejected", note: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (focused) ref.current?.scrollIntoView?.({ block: "start" }); }, [focused]);
  const pending = transfer.status === "pending";
  const short = pending && transfer.items.some((item) => item.quantity > (item.currentStock ?? 0));
  return (
    <article ref={ref} className={`transfer-card ${focused ? "is-focused" : ""}`} aria-label={`${transfer.number} — ${transfer.shopName}`}>
      <header>
        <div><h3><Store aria-hidden="true" />{transfer.shopName}</h3>
          <p>{transfer.number} · {t("transfers.askedBy", { name: transfer.requestedByName, at: formatDateTime(transfer.requestedAt) })}</p></div>
        <StatusBadge status={transfer.status} />
      </header>
      <table className="closing-table">
        <thead><tr><th scope="col">{t("transfers.col.product")}</th><th scope="col" className="num">{t("transfers.col.quantity")}</th>
          {(pending || transfer.status === "approved") && <th scope="col" className="num">{t(pending ? "transfers.col.stockAfter" : "transfers.col.stock")}</th>}</tr></thead>
        <tbody>{transfer.items.map((item) => {
          const missing = pending && item.quantity > (item.currentStock ?? 0);
          return <tr key={item.product} className={missing ? "is-missing" : ""}>
            <th scope="row">{item.name}</th>
            <td className="num">{formatQuantity(item.quantity)} {item.unit}</td>
            {pending && <td className="num">{missing ? t("transfers.onlyLeft", { quantity: formatQuantity(item.currentStock ?? 0) }) : `${formatQuantity(item.currentStock)} → ${formatQuantity((item.currentStock ?? 0) - item.quantity)}`}</td>}
            {transfer.status === "approved" && <td className="num">{formatQuantity(item.stockBefore)} → {formatQuantity(item.stockAfter)}</td>}
          </tr>;
        })}</tbody>
      </table>
      {transfer.note && <p className="closing-note">“{transfer.note}”</p>}
      {!pending && transfer.reviewedByName && <p className="transfer-review">{t(`transfers.reviewed.${transfer.status}`, { name: transfer.reviewedByName, at: formatDateTime(transfer.reviewedAt) })}{transfer.reviewNote && <em> “{transfer.reviewNote}”</em>}</p>}
      {short && <p className="alert alert-warning"><AlertTriangle aria-hidden="true" /><span>{t(isAdmin ? "transfers.shortAdmin" : "transfers.short")}</span></p>}
      {error && <div className="alert alert-danger" role="alert"><AlertTriangle aria-hidden="true" /><span>{error}</span></div>}
      {pending && isAdmin && <>
        <label className="field"><span className="field-label">{t("transfers.reviewNote")} <span className="opt">{t("common.optional")}</span></span>
          <input className="input" type="text" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} autoComplete="off" disabled={busy} /></label>
        <footer>
          <button type="button" className="btn btn-danger-soft" disabled={busy} onClick={() => onDecide("rejected", note.trim())}><X aria-hidden="true" />{t("transfers.reject")}</button>
          <button type="button" className="btn btn-primary" disabled={busy || short} onClick={() => onDecide("approved", note.trim())}><Check aria-hidden="true" />{t("transfers.approve")}</button>
        </footer>
      </>}
      {pending && !isAdmin && <footer><button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}><Ban aria-hidden="true" />{t("transfers.cancel")}</button></footer>}
    </article>
  );
}

/** Every request for an administrator, their own for the stock manager. */
export default function TransferRequests({ isAdmin, focused, version, onChanged }: { isAdmin: boolean; focused: string | null; version: number; onChanged: (stockMoved: boolean) => void }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<"pending" | "">(isAdmin && !focused ? "pending" : "");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<TransferList | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ id: string; message: string } | null>(null);
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const next = await transferApi.list({ page: String(page), limit: "10", ...(status ? { status } : {}) });
      if (current === sequence.current) { setList(next); setError(""); }
    } catch (reason) {
      if (current === sequence.current) setError((reason as Error).message);
    }
  }, [page, status]);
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
    } catch (reason) {
      setRefusal({ id: transfer._id, message: (reason as Error).message });
      void load(); // decided elsewhere, or the stock moved: show it as it is now
    } finally {
      setBusyId(null);
    }
  };

  const filter = (value: "pending" | "") => { setPage(1); setList(null); setStatus(value); };
  return (
    <div className="grid gap-3">
      {isAdmin && <div className="segmented segmented-sm" role="radiogroup" aria-label={t("common.status")}>
        <button type="button" role="radio" aria-checked={status === "pending"} onClick={() => filter("pending")}>{t("transfers.filter.pending")}</button>
        <button type="button" role="radio" aria-checked={status === ""} onClick={() => filter("")}>{t("transfers.filter.all")}</button>
      </div>}
      {error && !list ? <ErrorState action={<button type="button" className="btn btn-primary" onClick={() => void load()}>{t("common.retry")}</button>}>{error}</ErrorState>
        : !list ? <LoadingState />
        : list.data.length === 0 ? <EmptyState title={t(status ? "transfers.emptyPending" : "transfers.empty")} icon={<ClipboardList aria-hidden="true" />} />
        : list.data.map((transfer) => (
          <TransferCard key={transfer._id} transfer={transfer} isAdmin={isAdmin} focused={focused === transfer._id} busy={busyId !== null} error={refusal?.id === transfer._id ? refusal.message : ""}
            onDecide={(decision, note) => void act(transfer, () => transferApi.decide(transfer._id, decision, note), t(`transfers.done.${decision}`), decision === "approved")}
            onCancel={() => void act(transfer, () => transferApi.cancel(transfer._id), t("transfers.done.cancelled"), false)} />
        ))}
      {list && list.pagination.totalPages > 1 && <Pager pagination={list.pagination} onPage={setPage} />}
    </div>
  );
}
