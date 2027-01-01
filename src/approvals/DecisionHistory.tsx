import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { useTranslation } from "react-i18next";
import Pager from "../components/inventory/Pager";
import PeriodPicker from "../components/inventory/PeriodPicker";
import ResponsiveTable from "../components/ui/ResponsiveTable";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States";
import ExportButtons from "../exports/ExportButtons";
import { fetchAllRows, type TableReport } from "../exports/tableReport";
import { initialPeriodSelection, usePeriodRange } from "../hooks/usePeriodRange";
import { formatDateTime, formatStamp } from "../i18n/format";
import { request } from "../lib/request";
import type { Pagination } from "../types/inventory";
import { describePeriod, periodQuery } from "../utils/dashboardPeriod";

interface Decision { _id: string; action: string; reference?: string; reason?: string; status: "approved" | "rejected"; requestedByName: string; requestedAt: string; reviewedByName: string; reviewedAt: string; reviewNote?: string }
interface Answer { data: Decision[]; summary: { approved: number; rejected: number }; pagination: Pagination }

/** What administrators approved or refused during a period, modified sales included. */
export default function DecisionHistory({ version }: { version: number }) {
  const { t } = useTranslation();
  const [selection, setSelection] = useState(() => initialPeriodSelection());
  const range = usePeriodRange(selection, version);
  const [page, setPage] = useState(1);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState("");
  const query = range ? periodQuery(range) : "";
  useEffect(() => {
    if (!query) return;
    let current = true;
    setError("");
    request<Answer>("GET", `/approvals/history?${query}&page=${page}&limit=50`)
      .then(({ data }) => { if (current) setAnswer(data); })
      .catch((reason: Error) => { if (current) setError(reason.message); });
    return () => { current = false; };
  }, [query, page, version]);

  const action = (row: Decision) => t(`audit.actions.${row.action.replace(".", "_")}`, { defaultValue: row.action });
  const outcome = (row: Decision) => t(row.status === "approved" ? "approvals.history.isApproved" : "approvals.history.isRejected");
  const exportDecisions = async (): Promise<TableReport> => {
    const { rows, first } = await fetchAllRows<Decision, Answer>("/approvals/history", new URLSearchParams(query), (one) => ({ rows: one.data, hasNextPage: one.pagination.hasNextPage }));
    return {
      name: "approbations", title: t("approvals.history.title"), subtitle: range ? describePeriod(range) : "",
      columns: [
        { label: t("common.date"), width: 18 }, { label: t("approvals.history.request"), width: 28 }, { label: t("exports.col.number"), width: 32 }, { label: t("approvals.history.by"), width: 16 },
        { label: t("approvals.history.decision"), width: 14 }, { label: t("approvals.history.admin"), width: 16 }, { label: t("approvals.reason"), width: 28 },
      ],
      rows: rows.map((row) => [formatStamp(row.reviewedAt), action(row), row.reference ?? "", row.requestedByName, outcome(row), row.reviewedByName, row.reason ?? ""]),
      totals: [[t("approvals.history.approved"), String(first.summary.approved)], [t("approvals.history.rejected"), String(first.summary.rejected)]],
    };
  };
  const rows = answer?.data ?? [];
  return (
    <section className="card" aria-labelledby="decisions-title">
      <header className="card-header"><h2 id="decisions-title" className="section-title"><History aria-hidden="true" className="inline-icon" />{t("approvals.history.title")}</h2>
        {answer && <span className="badge num">{answer.summary.approved + answer.summary.rejected}</span>}</header>
      <div className="module-tools">
        <PeriodPicker value={selection} onChange={(next) => { setSelection(next); setPage(1); }} range={range} />
        <ExportButtons prepare={exportDecisions} disabled={!answer} />
      </div>
      {error ? <ErrorState>{error}</ErrorState> : !answer ? <LoadingState /> : rows.length === 0 ? <EmptyState title={t("approvals.history.empty")} icon={<History aria-hidden="true" />} /> : (
        <ResponsiveTable className="report-table" aria-label={t("approvals.history.title")}>
          <thead><tr><th>{t("common.date")}</th><th>{t("approvals.history.request")}</th><th>{t("approvals.history.by")}</th><th>{t("approvals.history.decision")}</th><th>{t("approvals.history.admin")}</th></tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row._id}>
              <td className="whitespace-nowrap">{formatDateTime(row.reviewedAt)}</td>
              <td><strong>{action(row)}</strong>{row.reference && <small className="block mono">{row.reference}</small>}</td>
              <td>{row.requestedByName}</td>
              <td><span className={`badge ${row.status === "approved" ? "badge-success" : "badge-danger"}`}>{outcome(row)}</span></td>
              <td>{row.reviewedByName}</td>
            </tr>))}</tbody>
        </ResponsiveTable>
      )}
      {answer && <Pager pagination={answer.pagination} onPage={setPage} />}
    </section>
  );
}
