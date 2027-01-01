import { openingReason } from "../../cashClosing/opening";
import { useCallback, useEffect, useRef, useState } from "react";
import { Banknote, CircleArrowDown, CornerDownRight, Eye, RefreshCw, ShieldCheck, Vault, WalletCards } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import PageHeader from "../../components/ui/PageHeader";
import Pager from "../../components/inventory/Pager";
import PeriodPicker from "../../components/inventory/PeriodPicker";
import ExportButtons from "../../exports/ExportButtons";
import { fetchAllRows, type TableReport } from "../../exports/tableReport";
import { initialPeriodSelection, usePeriodRange } from "../../hooks/usePeriodRange";
import { describePeriod, type PeriodRange } from "../../utils/dashboardPeriod";
import ResponsiveTable from "../../components/ui/ResponsiveTable";
import { EmptyState, ErrorState, Skeleton } from "../../components/ui/States";
import { useLiveRefresh } from "../../lib/live";
import { closingApi, type ClosingDetail as Detail, type ClosingRow } from "../../cashClosing/api";
import { formatFC, formatUSD } from "../../i18n/format";
import type { Pagination } from "../../types/inventory";
import { KpiCard } from "../analytics/ReportParts";
import AdminCount from "./AdminCount";
import ClosingDetail from "./ClosingDetail";
import { longDay, shortDay, signedUSD } from "../../cashClosing/format";
import { OutcomeBadge, ReviewBadge, StatusBadge } from "./parts";

const NO_FILTER = { supervisor: "", status: "", outcome: "", carryForward: "", sort: "date_desc" };

function filterQuery(filters: typeof NO_FILTER, range: PeriodRange | null) {
  const query = new URLSearchParams(range ? { from: range.from, to: range.to } : {});
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  return query;
}

function LatestSummary({ latest: { reported: closing, report }, onOpen }: { latest: Detail; onOpen: () => void }) {
  const { t } = useTranslation();
  const tone = closing.outcome === "shortage" ? "loss" : closing.outcome === "balanced" ? "gain" : "neutral";
  return (
    <section aria-labelledby="closing-latest" className={`closing-latest is-${closing.outcome}`}>
      <div className="section-row">
        <h2 id="closing-latest" className="section-title">{t("cashClosing.latest", { date: longDay(closing.businessDate) })}</h2>
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpen}><Eye aria-hidden="true" />{t("cashClosing.examine")}</button>
      </div>
      <div className="kpi-grid">
        <KpiCard tone="accent" icon={<Banknote />} label={t("cashClosing.declared")} value={formatUSD(closing.normalizedPhysicalCashUSD)} hint={closing.physicalCashFC ? `${formatUSD(closing.physicalCashUSD)} + ${formatFC(closing.physicalCashFC)}` : t("cashClosing.hint.declared")} />
        <KpiCard icon={<WalletCards />} label={t("cashClosing.netCash")} value={formatUSD(closing.theoreticalNetCashUSD)} hint={t("cashClosing.hint.netCash")} />
        <KpiCard tone={tone} icon={<Vault />} label={t("cashClosing.discrepancy")} value={signedUSD(closing.discrepancyUSD)} extra={<OutcomeBadge outcome={closing.outcome} />} hint={t("cashClosing.hint.discrepancy")} />
        <KpiCard icon={<CircleArrowDown />} label={t("reports.bridge.opening")} value={formatUSD(report.openingCash)} extra={report.opening && <small>{openingReason(t, report.opening)}</small>} hint={t("reports.bridge.openingHelp")} />
        <KpiCard icon={<ShieldCheck />} label={t("cashClosing.validationStatus")} value={<StatusBadge closing={{ status: closing.status }} />} extra={closing.reviewRequired ? <ReviewBadge /> : undefined} hint={closing.declaredByName} />
        <KpiCard icon={<CornerDownRight />} label={t("cashClosing.carryStatus")} value={<span className="closing-kpi-text">{t(`cashClosing.carry.${closing.carryForwardStatus}`)}</span>}
          hint={closing.carryForwardBusinessDate ? longDay(closing.carryForwardBusinessDate) : t("cashClosing.hint.carry")} />
      </div>
    </section>
  );
}

export default function AdminClosings() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const requested = params.get("closing");
  const openId = requested && /^[a-f0-9]{24}$/i.test(requested) ? requested : null;
  const [filters, setFilters] = useState(NO_FILTER);
  const [refresh, setRefresh] = useState(0);
  const [selection, setSelection] = useState(() => initialPeriodSelection());
  const range = usePeriodRange(selection, refresh);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<ClosingRow[] | null>(null);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [latest, setLatest] = useState<Detail | null>(null);
  const [supervisors, setSupervisors] = useState<{ _id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // A sale, an entry or an expense: the amounts follow, a count being typed is not touched.
  const [moved, setMoved] = useState(0);
  useLiveRefresh(["sales", "entries", "expenses"], () => setMoved((value) => value + 1));
  const sequence = useRef(0);

  const show = (id: string | null) => setParams((current) => { const next = new URLSearchParams(current); if (id) next.set("closing", id); else next.delete("closing"); return next; }, { replace: true });

  useEffect(() => {
    const current = ++sequence.current;
    const query = filterQuery(filters, range);
    query.set("page", String(page));
    query.set("limit", "50");
    setLoading(true);
    setError("");
    closingApi.list(query)
      .then((result) => { if (current === sequence.current) { setRows(result.data); setPagination(result.pagination); } })
      .catch((reason: Error) => { if (current === sequence.current) setError(reason.message); })
      .finally(() => { if (current === sequence.current) setLoading(false); });
  }, [filters, range, page, refresh, moved]);

  // The headline cards always show the latest closing, whatever the filters.
  useEffect(() => {
    let active = true;
    closingApi.list(new URLSearchParams({ limit: "1" }))
      .then((result) => (result.data[0] ? closingApi.detail(result.data[0]._id) : null))
      .then((result) => { if (active) setLatest(result); })
      .catch(() => undefined);
    closingApi.supervisors().then((list) => { if (active) setSupervisors(list); }).catch(() => undefined);
    return () => { active = false; };
  }, [refresh, moved]);

  const reload = useCallback(() => setRefresh((value) => value + 1), []);
  const filter = (key: keyof typeof NO_FILTER, value: string) => { setPage(1); setFilters((current) => ({ ...current, [key]: value })); };
  const filtered = Object.entries(filters).some(([key, value]) => key !== "sort" && value !== "");
  const select = (key: keyof typeof NO_FILTER, label: string, options: [string, string][], all = true) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="input" value={filters[key]} onChange={(event) => filter(key, event.target.value)}>
        {all && <option value="">{t("common.all")}</option>}
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );


  const exportClosings = async (): Promise<TableReport> => {
    const { rows: all } = await fetchAllRows<ClosingRow, { data: ClosingRow[]; pagination: Pagination }>("/cash-closings", filterQuery(filters, range), (answer) => ({ rows: answer.data, hasNextPage: answer.pagination.hasNextPage }));
    return {
      name: "clotures", title: t("cashClosing.historyTitle"), subtitle: range ? describePeriod(range) : "",
      columns: [
        { label: t("cashClosing.businessDate"), width: 18 }, { label: t("cashClosing.col.supervisor"), width: 24 }, { label: t("cashClosing.netCash"), width: 20, align: "right" }, { label: t("cashClosing.col.declared"), width: 20, align: "right" },
        { label: t("cashClosing.col.discrepancy"), width: 18, align: "right" }, { label: t("cashClosing.validationStatus"), width: 20 }, { label: t("cashClosing.col.carry"), width: 26 },
      ],
      rows: all.map((row) => [shortDay(row.businessDate), row.declaredByName, formatUSD(row.theoreticalNetCashUSD), formatUSD(row.normalizedPhysicalCashUSD), signedUSD(row.discrepancyUSD), t(`cashClosing.status.${row.status}`), t(`cashClosing.carry.${row.carryForwardStatus}`)]),
    };
  };

  return (
    <div className="page closing-page">
      <PageHeader eyebrow={t("nav.sections.reports")} icon={<Banknote aria-hidden="true" />} title={t("cashClosing.title")} description={t("cashClosing.subtitleAdmin")}
        actions={<button type="button" className="btn btn-secondary" onClick={reload} disabled={loading}><RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />{t("common.refresh")}</button>} />

      <AdminCount version={refresh} onCounted={reload} />

      {latest && <LatestSummary latest={latest} onOpen={() => show(latest.reported._id)} />}

      <section className="card" aria-labelledby="closing-list">
        <header className="card-header"><h2 id="closing-list" className="section-title">{t("cashClosing.historyTitle")}</h2></header>
        <div className="module-tools">
          <PeriodPicker all value={selection} onChange={(next) => { setSelection(next); setPage(1); }} range={range} />
          <ExportButtons prepare={exportClosings} disabled={!rows} />
        </div>
        <div className="closing-filters">
          {select("supervisor", t("cashClosing.supervisor"), supervisors.map((person) => [person._id, person.name]))}
          {select("status", t("common.status"), (["submitted", "validated", "rejected"] as const).map((value) => [value, t(`cashClosing.status.${value}`)]))}
          {select("outcome", t("cashClosing.discrepancy"), (["balanced", "shortage", "surplus"] as const).map((value) => [value, t(`cashClosing.outcome.${value}`)]))}
          {select("carryForward", t("cashClosing.carryStatus"), (["none", "eligible", "carried_forward", "withdrawn"] as const).map((value) => [value, t(`cashClosing.carry.${value}`)]))}
          {select("sort", t("cashClosing.sort.label"), (["date_desc", "date_asc", "discrepancy_asc", "discrepancy_desc"] as const).map((value) => [value, t(`cashClosing.sort.${value}`)]), false)}
          {filtered && <button type="button" className="btn btn-ghost" onClick={() => { setPage(1); setFilters(NO_FILTER); }}>{t("cashClosing.clearFilters")}</button>}
        </div>
        {error ? <ErrorState action={<button type="button" className="btn btn-primary" onClick={reload}>{t("common.retry")}</button>}>{error}</ErrorState>
          : !rows ? <div className="card-body grid gap-3" role="status" aria-label={t("common.loading")}>{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-10 w-full" />)}</div>
          : rows.length === 0 ? <EmptyState title={t(filtered ? "cashClosing.emptyFiltered" : "cashClosing.empty")} icon={<Banknote aria-hidden="true" />}>{filtered ? undefined : t("cashClosing.emptyHint")}</EmptyState>
          : <div aria-busy={loading} className={loading ? "is-refreshing" : ""}><ResponsiveTable stack="lg" className="report-table">
            <thead><tr>
              <th>{t("cashClosing.businessDate")}</th><th>{t("cashClosing.col.supervisor")}</th><th className="is-num">{t("cashClosing.netCash")}</th><th className="is-num">{t("cashClosing.col.declared")}</th>
              <th className="is-num">{t("cashClosing.col.discrepancy")}</th><th>{t("cashClosing.validationStatus")}</th><th>{t("cashClosing.col.carry")}</th><th className="is-actions">{t("common.actions")}</th>
            </tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row._id}>
                <td className="whitespace-nowrap"><strong>{shortDay(row.businessDate)}</strong></td>
                <td>{row.declaredByName}</td>
                <td className="num is-num">{formatUSD(row.theoreticalNetCashUSD)}</td>
                <td className="num is-num">{formatUSD(row.normalizedPhysicalCashUSD)}</td>
                <td className="num is-num"><div className="closing-gap"><strong>{signedUSD(row.discrepancyUSD)}</strong><OutcomeBadge outcome={row.outcome} /></div></td>
                <td><div className="closing-badges"><StatusBadge closing={{ status: row.status }} />{row.reviewRequired && <ReviewBadge />}</div></td>
                <td>{t(`cashClosing.carry.${row.carryForwardStatus}`)}</td>
                <td className="is-actions"><button type="button" className="btn btn-secondary btn-sm" onClick={() => show(row._id)} aria-label={t("cashClosing.examineDay", { date: shortDay(row.businessDate) })}><Eye aria-hidden="true" />{t("cashClosing.examine")}</button></td>
              </tr>))}</tbody>
          </ResponsiveTable></div>}
        {pagination && <Pager pagination={pagination} onPage={setPage} disabled={loading} />}
      </section>

      {openId && <ClosingDetail key={openId} id={openId} onClose={() => show(null)} onChanged={reload} />}
    </div>
  );
}
