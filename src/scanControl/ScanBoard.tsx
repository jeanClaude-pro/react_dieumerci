import { CircleCheckBig, Hourglass, PackageCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ErrorState, Skeleton } from "../components/ui/States";
import { formatTimeOfDay, formatUSD } from "../i18n/format";

export interface BoardRow {
  id: string;
  receiptNumber: string;
  customer: string;
  amount: number;
  pieces: number;
  soldAt: string;
  paid: boolean;
  paidBy: string | null;
  paidAt: string | null;
  out: boolean;
  outBy: string | null;
  outAt: string | null;
}
export interface Board { waitingCount: number; waiting: BoardRow[]; doneCount: number; done: BoardRow[] }
export type Stage = "payment" | "exit";

/** The receipts waiting for this scanner, and those it handled today. */
export default function ScanBoard({ stage, board, error, latest, onRetry }: { stage: Stage; board: Board | null; error: string; latest?: string; onRetry: () => void }) {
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
          <h2 id={`scan-${kind}`} className="section-title"><Icon className="inline-icon" aria-hidden="true" />{t(`scanner.board.${stage}.${kind}`)}</h2>
          <span className={`badge ${kind === "done" ? "badge-success" : count ? "badge-warning" : ""}`}>{count}</span>
        </header>
        {rows.length === 0 ? <p className="field-hint">{t(`scanner.board.${stage}.${kind}Empty`)}</p> : (
          <ul>
            {rows.map((row) => (
              <li key={row.id} className={row.receiptNumber === latest ? "is-latest" : undefined}>
                <div>
                  <strong className="mono">{row.receiptNumber}</strong>
                  <span>{row.customer}{row.customer && " · "}{t("scanner.board.pieces", { count: row.pieces })}</span>
                  <small>
                    {kind === "waiting"
                      ? stage === "payment" ? t("scanner.board.soldAt", { time: formatTimeOfDay(row.soldAt) }) : t("scanner.board.paid", { by: by(row.paidBy, row.paidAt) })
                      : stage === "payment" ? t("scanner.board.paid", { by: by(row.paidBy, row.paidAt) }) : t("scanner.board.out", { by: by(row.outBy, row.outAt) })}
                  </small>
                </div>
                <div>
                  <strong className="num">{formatUSD(row.amount)}</strong>
                  {kind === "done" && stage === "payment" && <span className={`badge ${row.out ? "badge-info" : ""}`}>{row.out && <PackageCheck aria-hidden="true" />}{t(row.out ? "scanner.board.isOut" : "scanner.board.notOut")}</span>}
                </div>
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
