"use client";
import ResponsiveTable from "../../components/ui/ResponsiveTable";
import Dialog from "../../components/ui/Dialog";
import { EmptyState, LoadingState } from "../../components/ui/States";

import { formatDateGMT2, formatDateTimeGMT2 } from "../../utils/dateUtils";
import { useState, useEffect, useRef, useCallback } from "react";
import { serverUrl } from "../../utils/constants";
import { request } from "../../lib/request";
import Pager from "../../components/inventory/Pager";
import PeriodPicker from "../../components/inventory/PeriodPicker";
import ExportButtons from "../../exports/ExportButtons";
import { fetchAllRows, type TableReport } from "../../exports/tableReport";
import { initialPeriodSelection, usePeriodRange } from "../../hooks/usePeriodRange";
import type { Pagination } from "../../types/inventory";
import { describePeriod } from "../../utils/dashboardPeriod";
import { useTranslation } from "react-i18next";
import PageHeader from "../../components/ui/PageHeader";
import { formatNumber, formatUSD } from "../../i18n/format";
import {
  CheckCircle,
  Users,
  Search,
  Eye,
  Phone,
  Mail,
  Calendar,
  DollarSign,
  ShoppingBag,
  RefreshCw,
  AlertCircle,
  X } from "lucide-react";

interface Customer {
  _id: string;
  name: string;
  phone: string;
  email: string;
  totalPurchases: number;
  totalSpent: number;
  firstPurchaseDate: string;
  lastPurchaseDate: string;
  createdAt: string;
  updatedAt: string;
}

/** Worked out by the server over every page. */
interface CustomerSummary { customers: number; active: number; purchases: number; spent: number; averageTicket: number }
interface CustomersAnswer { customers: Customer[]; pagination: Pagination; summary: CustomerSummary }

export default function Customers() {
  const { t } = useTranslation();
  const [notice, setNotice] = useState<{ kind: "success" | "danger" | "info"; text: string } | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState(() => initialPeriodSelection());
  const range = usePeriodRange(selection);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [summary, setSummary] = useState<CustomerSummary>({ customers: 0, active: 0, purchases: 0, spent: 0, averageTicket: 0 });
  const everything = selection.unit === "all";
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [recalculating, setRecalculating] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(searchTerm.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  /** The period and the search, as the server reads them. "Tout": the purchases of a lifetime. */
  const query = useCallback(() => {
    const params = new URLSearchParams();
    if (!everything && range) { params.set("from", range.from); params.set("to", range.to); }
    if (search) params.set("search", search);
    return params;
  }, [everything, range, search]);

  const requestId = useRef(0);
  const fetchCustomers = useCallback(async () => {
    const id = ++requestId.current;
    const params = query();
    params.set("page", String(page));
    params.set("limit", "50");
    try {
      const { data } = await request<CustomersAnswer>("GET", `/customers?${params}`);
      if (id !== requestId.current) return;
      setCustomers(data.customers ?? []);
      setPagination(data.pagination ?? null);
      if (data.summary) setSummary(data.summary);
    } catch (error) {
      if (id === requestId.current) setNotice({ kind: "danger", text: (error as Error).message });
    } finally {
      if (id === requestId.current) { setLoading(false); setRefreshing(false); }
    }
  }, [query, page]);
  useEffect(() => { void fetchCustomers(); }, [fetchCustomers]);

  const refreshCustomers = async () => {
    setRefreshing(true);
    await fetchCustomers();
  };

  const formatDate = (dateString: string) => {
    if (!dateString || dateString === "null" || dateString === "undefined") return t("common.notAvailable");
    return formatDateGMT2(dateString) || t("common.notAvailable");
  };

  const formatDateTime = (dateString: string) => {
    if (!dateString || dateString === "null" || dateString === "undefined") return t("common.notAvailable");
    return formatDateTimeGMT2(dateString) || t("common.notAvailable");
  };

  const formatCurrency = (amount: number) => formatUSD(amount);

  const recalculateCustomerStats = async (customerId: string) => {
    try {
      setRecalculating(customerId);

      const response = await fetch(
        `${serverUrl}/customers/${customerId}/recalculate`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("token") || ""}`,
          },
        }
      );

      if (response.ok) {
        await fetchCustomers();
        setNotice({ kind: "success", text: t("customers.recalculated") });
      } else if (response.status === 404) {
        setNotice({ kind: "info", text: t("customers.recalcUnavailable") });
      } else {
        setNotice({ kind: "danger", text: t("customers.recalcFailed") });
      }
    } catch (error) {
      console.error("Error recalculating customer stats:", error);
      setNotice({ kind: "danger", text: t("customers.recalcFailed") });
    } finally {
      setRecalculating(null);
    }
  };

  const viewCustomerDetails = (customer: Customer) => {
    setSelectedCustomer(customer);
    setShowModal(true);
  };

  /** Every customer of the period, not only the page on screen. */
  const exportCustomers = async (): Promise<TableReport> => {
    const { rows, first } = await fetchAllRows<Customer, CustomersAnswer>("/customers", query(), (answer) => ({ rows: answer.customers, hasNextPage: answer.pagination.hasNextPage }));
    return {
      name: "clients",
      title: t("customers.title"),
      subtitle: range ? describePeriod(range) : "",
      columns: [
        { label: t("customers.col.customer"), width: 34 }, { label: t("entryHistory.phone"), width: 24 }, { label: t("entryHistory.email"), width: 30 },
        { label: t("customers.col.last"), width: 18 }, { label: t("customers.col.purchases"), width: 14, align: "right" }, { label: t("customers.col.spent"), width: 20, align: "right" },
      ],
      rows: rows.map((customer) => [customer.name, customer.phone ?? "", customer.email ?? "", formatDate(customer.lastPurchaseDate), formatNumber(customer.totalPurchases, 0), formatCurrency(customer.totalSpent)]),
      totals: [[t("customers.kpi.purchases"), formatNumber(first.summary.purchases, 0)], [t("customers.kpi.revenue"), formatCurrency(first.summary.spent)]],
    };
  };

  return (
    <div className="page space-y-4">
      <PageHeader
        eyebrow={t("nav.sections.stock")}
        icon={<Users aria-hidden="true" />}
        title={t("customers.title")}
        description={t("customers.subtitle")}
        actions={<>
          <ExportButtons prepare={exportCustomers} disabled={loading} />
          <button type="button" aria-label={t("customers.refreshLabel")} onClick={refreshCustomers} disabled={refreshing} className="btn btn-secondary">
            <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
            {refreshing ? t("customers.refreshing") : t("common.refresh")}
          </button>
        </>}
      />

      <div className="card module-tools">
        <PeriodPicker all value={selection} onChange={(next) => { setSelection(next); setPage(1); }} range={range} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="metric-card">
          <span className="metric-label flex items-center gap-1.5"><Users className="w-4 h-4 text-blue-600" aria-hidden="true" />{t("customers.kpi.customers")}</span>
          <span className="metric-value num">{formatNumber(summary.customers, 0)}</span>
          <span className="text-xs text-gray-500">{t("customers.kpi.active", { count: summary.active })}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label flex items-center gap-1.5"><DollarSign className="w-4 h-4 text-green-600" aria-hidden="true" />{t("customers.kpi.revenue")}</span>
          <span className="metric-value num">{formatCurrency(summary.spent)}</span>
          <span className="text-xs text-gray-500">{t("customers.kpi.revenueHint")}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label flex items-center gap-1.5"><ShoppingBag className="w-4 h-4 text-gray-500" aria-hidden="true" />{t("customers.kpi.purchases")}</span>
          <span className="metric-value num">{formatNumber(summary.purchases, 0)}</span>
          <span className="text-xs text-gray-500">{t("customers.kpi.average", { value: formatCurrency(summary.averageTicket) })}</span>
        </div>
        <div className="flex items-end max-lg:col-span-2">
          <div className="input-group w-full">
            <Search aria-hidden="true" />
            <input aria-label={t("customers.searchLabel")} type="search" placeholder={t("customers.searchPlaceholder")}
              className="input" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
          </div>
        </div>
      </div>

      {notice && (
        <div className={`alert alert-${notice.kind}`} role={notice.kind === "danger" ? "alert" : "status"}>
          {notice.kind === "danger" ? <AlertCircle aria-hidden="true" /> : <CheckCircle aria-hidden="true" />}
          <span className="flex-1 whitespace-pre-line">{notice.text}</span>
          <button type="button" aria-label={t("common.closeMessage")} onClick={() => setNotice(null)} className="btn btn-ghost btn-icon btn-sm -my-1 -mr-1"><X aria-hidden="true" /></button>
        </div>
      )}

      {everything && customers.some((customer) => customer.totalPurchases > 0 && (customer.totalSpent === 0 || customer.totalSpent > 100000)) && (
        <div className="alert alert-warning" role="status">
          <AlertCircle aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">{t("customers.statsWarnTitle")}</p>
            <p className="text-sm">{t("customers.statsWarnBody")}</p>
          </div>
        </div>
      )}

      <section className="card" aria-labelledby="customers-list-title">
        <div className="card-header">
          <h2 id="customers-list-title" className="section-title flex items-center gap-2">
            <Users className="w-4 h-4 text-gray-500" aria-hidden="true" />
            {t("customers.directory")}
            <span className="badge num">{formatNumber(summary.customers, 0)}</span>
          </h2>
        </div>
        {loading ? (
          <LoadingState label={t("customers.loading")} />
        ) : customers.length === 0 ? (
          <EmptyState title={t("customers.emptyTitle")} icon={<Users aria-hidden="true" />}>
            {t("customers.emptyBody")}
          </EmptyState>
        ) : (
          <ResponsiveTable className="report-table" aria-label={t("customers.directory")}>
            <thead>
              <tr>
                <th className="is-text">{t("customers.col.customer")}</th>
                <th className="is-text">{t("customers.col.contact")}</th>
                <th className="is-num">{t("customers.col.purchases")}</th>
                <th className="is-num">{t("customers.col.spent")}</th>
                <th className="is-text">{t("customers.col.last")}</th>
                <th className="is-text is-actions">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => (
                <tr key={customer._id}>
                  <td className="is-text">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 shrink-0 rounded-full bg-blue-50 flex items-center justify-center" aria-hidden="true">
                        <span className="text-sm font-medium text-blue-600">{customer.name.charAt(0).toUpperCase()}</span>
                      </div>
                      <div>
                        <div className="font-medium text-gray-900">{customer.name}</div>
                        <div className="text-xs text-gray-500">{t("customers.since", { date: formatDate(customer.createdAt) })}</div>
                      </div>
                    </div>
                  </td>
                  <td className="is-text">
                    <div className="text-gray-900 flex items-center gap-1"><Phone className="w-3 h-3" aria-hidden="true" />{customer.phone}</div>
                    {customer.email && <div className="text-xs text-gray-500 flex items-center gap-1"><Mail className="w-3 h-3" aria-hidden="true" />{customer.email}</div>}
                  </td>
                  <td className="num is-num">{formatNumber(customer.totalPurchases, 0)}</td>
                  <td className="num is-num"><strong>{formatCurrency(customer.totalSpent)}</strong></td>
                  <td className="is-text whitespace-nowrap text-gray-500">{formatDate(customer.lastPurchaseDate)}</td>
                  <td className="is-text is-actions">
                    <div className="flex gap-1 whitespace-nowrap">
                      <button type="button" aria-label={t("customers.viewDetails")} title={t("customers.viewDetails")} onClick={() => viewCustomerDetails(customer)} className="btn btn-ghost btn-sm">
                        <Eye aria-hidden="true" /><span className="ui-action-label">{t("common.details")}</span>
                      </button>
                      <button type="button" aria-label={t("customers.recalculate")} title={t("customers.recalculate")} onClick={() => recalculateCustomerStats(customer._id)} disabled={recalculating === customer._id} className="btn btn-ghost btn-sm">
                        <RefreshCw className={recalculating === customer._id ? "animate-spin" : ""} aria-hidden="true" /><span className="ui-action-label">{t("customers.recalculateShort")}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        )}
        {pagination && <Pager pagination={pagination} onPage={setPage} disabled={loading} />}
      </section>

      {showModal && selectedCustomer && (
        <Dialog label={t("customers.detailsTitle")} onClose={() => setShowModal(false)}>
          <div className="dialog-panel max-w-2xl">
            <header className="dialog-head">
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 rounded-full bg-blue-100 flex items-center justify-center" aria-hidden="true">
                  <span className="text-lg font-medium text-blue-600">{selectedCustomer.name.charAt(0).toUpperCase()}</span>
                </div>
                <div>
                  <h3 className="dialog-title">{selectedCustomer.name}</h3>
                  <p className="dialog-subtitle">{t("customers.since", { date: formatDate(selectedCustomer.createdAt) })}</p>
                </div>
              </div>
              <button type="button" aria-label={t("common.close")} onClick={() => setShowModal(false)} className="btn btn-ghost btn-icon btn-sm"><X aria-hidden="true" /></button>
            </header>
            <div className="dialog-body space-y-4">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div><dt className="text-gray-500">{t("customers.phoneNumber")}</dt><dd className="font-medium flex items-center gap-2"><Phone className="w-4 h-4 text-gray-400" aria-hidden="true" />{selectedCustomer.phone}</dd></div>
                {selectedCustomer.email && <div><dt className="text-gray-500">{t("entryHistory.email")}</dt><dd className="font-medium flex items-center gap-2"><Mail className="w-4 h-4 text-gray-400" aria-hidden="true" />{selectedCustomer.email}</dd></div>}
              </dl>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="metric-card"><span className="metric-label flex items-center gap-1.5"><ShoppingBag className="w-4 h-4" aria-hidden="true" />{t("customers.totalPurchases")}</span><span className="metric-value num">{formatNumber(selectedCustomer.totalPurchases, 0)}</span></div>
                <div className="metric-card"><span className="metric-label flex items-center gap-1.5"><DollarSign className="w-4 h-4" aria-hidden="true" />{t("customers.totalSpent")}</span><span className="metric-value num">{formatCurrency(selectedCustomer.totalSpent)}</span></div>
                <div className="metric-card"><span className="metric-label flex items-center gap-1.5"><Calendar className="w-4 h-4" aria-hidden="true" />{t("customers.firstPurchase")}</span><span className="text-sm font-semibold">{formatDateTime(selectedCustomer.firstPurchaseDate)}</span></div>
                <div className="metric-card"><span className="metric-label flex items-center gap-1.5"><Calendar className="w-4 h-4" aria-hidden="true" />{t("customers.lastPurchase")}</span><span className="text-sm font-semibold">{formatDateTime(selectedCustomer.lastPurchaseDate)}</span></div>
              </div>
            </div>
            <footer className="dialog-foot">
              <button type="button" onClick={() => setShowModal(false)} className="btn btn-secondary">{t("common.close")}</button>
              <button type="button" onClick={() => recalculateCustomerStats(selectedCustomer._id)} disabled={recalculating === selectedCustomer._id} className="btn btn-primary">
                <RefreshCw className={recalculating === selectedCustomer._id ? "animate-spin" : ""} aria-hidden="true" />{t("customers.recalculate")}
              </button>
            </footer>
          </div>
        </Dialog>
      )}
    </div>
  );
}
