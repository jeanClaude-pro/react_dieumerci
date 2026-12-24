import { CircleCheckBig, Hourglass } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ErrorState, Skeleton } from "../components/ui/States";
import { formatTimeOfDay, formatUSD } from "../i18n/format";

export interface BoardRow {
  id: string;
  receiptNumber: string;
  customer: string;
  amount: number;
  pieces: number;
  paidBy: string | null;
  paidAt: string | null;
  outBy: string | null;
  outAt: string | null;
}
export interface Board { waitingCount: number; waiting: BoardRow[]; doneCount: number; done: BoardRow[] }

/** The receipts paid and waiting at the exit, and those that went out today. */
export default function ScanBoard({ board, error, latest, onRetry }: { board: Board | null; error: string; latest?: string; onRetry: () => void }) {
  const { t } = useTranslation();
  if (!board) return error
    ? <div className="card"><ErrorState action={<button type="button" className="btn btn-secondary" onClick={onRetry}>{t("common.retry")}</button>}>{error}</ErrorState></div>
    : <div className="card card-body grid gap-3" role="status" aria-label={t("common.loading")}><Skeleton className="h-5 w-40" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>;

  const by = (name: string | null, at: string | null) => [at && formatTimeOfDay(at), name].filter(Boolean).join(" · ");
  const list = (kind: "waiting" | "done") => {
    const rows = board[kind];
    const count = board[`${kind}Count`];
    const Icon = kind === "waiting" ? Hourglass : CircleCheckBig;
    return (
      <section className="card scan-list" aria-labelledby={`scan-${kind}`}>
        <header>
          <h2 id={`scan-${kind}`} className="section-title"><Icon className="inline-icon" aria-hidden="true" />{t(`scanner.board.${kind}`)}</h2>
          <span className={`badge ${kind === "done" ? "badge-success" : count ? "badge-warning" : ""}`}>{count}</span>
        </header>
        {rows.length === 0 ? <p className="field-hint">{t(`scanner.board.${kind}Empty`)}</p> : (
          <ul>
            {rows.map((row) => (
              <li key={row.id} className={row.receiptNumber === latest ? "is-latest" : undefined}>
                <div>
                  <strong className="mono">{row.receiptNumber}</strong>
                  <span>{row.customer}{row.customer && " · "}{t("scanner.board.pieces", { count: row.pieces })}</span>
                  <small>
                    {kind === "waiting" ? t("scanner.board.paid", { by: by(row.paidBy, row.paidAt) }) : t("scanner.board.out", { by: by(row.outBy, row.outAt) })}
                  </small>
                </div>
                <div><strong className="num">{formatUSD(row.amount)}</strong></div>
              </li>
            ))}
          </ul>
        )}
        {count > rows.length && <p className="field-hint">{t("scanner.board.more", { count: count - rows.length })}</p>}
      </section>
    );
  };
  return <div className="scan-board">{list("waiting")}{list("done")}</div>;
}
