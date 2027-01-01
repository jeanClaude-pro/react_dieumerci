import { useEffect, useRef, useState } from "react";
import { createAttemptKey } from "../lib/attemptKey";
import { request } from "../lib/request";
import { Info, Landmark, Plus } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState } from "../components/ui/States";
import { canDo } from "../access/access";
import { useAuth } from "../hooks/useAuth";
import PeriodPicker from "../components/inventory/PeriodPicker";
import ExportButtons from "../exports/ExportButtons";
import type { TableReport } from "../exports/tableReport";
import { initialPeriodSelection, usePeriodRange } from "../hooks/usePeriodRange";
import { describePeriod, periodQuery } from "../utils/dashboardPeriod";
import type { CreditorHistory } from "../types/records";
import { useTranslation } from "react-i18next";
import { formatDate, formatUSD } from "../i18n/format";

type Creditor = { _id: string; name: string; type: "person" | "bank" | "company"; phone: string; address: string; isActive: boolean; totalBorrowed: number; totalRepaid: number; remainingBalance: number; period?: { borrowed: number; repaid: number } };
type Movement = { _id: string; kind: "loan" | "repayment"; at: string; creditor: string; amountUSD: number; reference: string };
type Overview = { creditors: Creditor[]; movements: Movement[]; summary: { borrowed: number; repaid: number; outstanding: number } };
const money = (n: number) => formatUSD(n || 0);

export default function Remboursements() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [creditors, setCreditors] = useState<Creditor[]>([]);
  const [selected, setSelected] = useState("");
  const [history, setHistory] = useState<CreditorHistory | null>(null);
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ name: "", type: "person", phone: "", address: "" });
  const [loan, setLoan] = useState({ enteredAmount: "", enteredCurrency: "USD", exchangeRate: "", borrowedAt: new Date().toISOString().slice(0, 10), reference: "", note: "" });

  const busy = useRef(false);
  const [attempts] = useState(() => ({ creditor: createAttemptKey(), loan: createAttemptKey() }));

  const [selection, setSelection] = useState(() => initialPeriodSelection());
  const range = usePeriodRange(selection);
  const [overview, setOverview] = useState<Overview | null>(null);
  const sequence = useRef(0);
  const load = async () => {
    if (!range) return;
    const id = ++sequence.current;
    const { data } = await request<Overview>("GET", `/creditors/overview?${periodQuery(range)}`);
    if (id !== sequence.current) return; // another period was asked meanwhile
    setCreditors(data.creditors);
    setOverview(data);
  };
  const loadRef = useRef(load);
  loadRef.current = load;
  const loadHistory = async (id: string) => { setSelected(id); setHistory(null); setHistory((await request<CreditorHistory>("GET", `/creditors/${id}/history`)).data); };
  /** Runs one operation at a time; says what the server refused, or that nothing is confirmed. */
  const run = async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try { await action(); } catch (reason) { setMessage((reason as Error).message); } finally { busy.current = false; }
  };
  const failed = (reason: Error) => setMessage(reason.message);
  useEffect(() => { loadRef.current().catch((reason: Error) => setMessage(reason.message)); }, [range]);
  const createCreditor = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await request("POST", "/creditors", form, { "X-Idempotency-Key": attempts.creditor.for(form) });
      attempts.creditor.done();
      setMessage(t("debts.creditorAdded"));
      setForm({ name: "", type: "person", phone: "", address: "" });
      await load();
    });
  };
  const addLoan = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const amount = Number(loan.enteredAmount);
      const rate = loan.enteredCurrency === "FC" ? Number(loan.exchangeRate) : (Number(loan.exchangeRate) || 1);
      const body = { ...loan, enteredAmount: amount, exchangeRate: rate, amount: amount, amountUSD: loan.enteredCurrency === "FC" ? amount / rate : amount, amountFC: loan.enteredCurrency === "FC" ? amount : amount * rate };
      await request("POST", `/creditors/${selected}/loans`, body, { "X-Idempotency-Key": attempts.loan.for({ selected, ...body }) });
      attempts.loan.done();
      setMessage(t("debts.loanRecorded"));
      setLoan({ ...loan, enteredAmount: "", reference: "", note: "" });
      await load();
      await loadHistory(selected);
    });
  };

  const exportDebts = (): TableReport => ({
    name: "dettes",
    title: t("debts.title"),
    subtitle: range ? describePeriod(range) : "",
    columns: [{ label: t("common.date"), width: 20 }, { label: t("debts.movement"), width: 20 }, { label: t("debts.creditor"), width: 36 }, { label: t("debts.reference"), width: 40 }, { label: t("debts.amount"), width: 20, align: "right" }],
    rows: (overview?.movements ?? []).map((row) => [formatDate(row.at), t(row.kind === "loan" ? "debts.loan" : "debts.repayment"), row.creditor, row.reference, money(row.amountUSD)]),
    totals: overview ? [[t("debts.borrowed"), money(overview.summary.borrowed)], [t("debts.repaid"), money(overview.summary.repaid)], [t("debts.balanceToday"), money(overview.summary.outstanding)]] : undefined,
  });

  return <div className="page space-y-5">
    <PageHeader eyebrow={t("nav.sections.steering")} icon={<Landmark aria-hidden="true" />} title={t("debts.title")} description={t("debts.subtitle")} actions={<ExportButtons prepare={exportDebts} disabled={!overview} />} />
    {message && <div className="alert alert-info" role="status"><Info aria-hidden="true" /><span>{message}</span></div>}

    <section className="card" aria-labelledby="debts-period-title">
      <h2 id="debts-period-title" className="sr-only">{t("period.label")}</h2>
      <div className="module-tools"><PeriodPicker all value={selection} onChange={setSelection} range={range} /></div>
      {overview && <div className="card-body space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="metric-card"><span className="metric-label">{t("debts.borrowed")}</span><span className="metric-value num">{money(overview.summary.borrowed)}</span></div>
          <div className="metric-card"><span className="metric-label">{t("debts.repaid")}</span><span className="metric-value num">{money(overview.summary.repaid)}</span></div>
          <div className="metric-card"><span className="metric-label">{t("debts.balanceToday")}</span><span className="metric-value num">{money(overview.summary.outstanding)}</span></div>
        </div>
        {overview.movements.length === 0 ? <p className="text-sm text-gray-500">{t("debts.noMovement")}</p>
          : <ul className="divide-y divide-gray-100">{overview.movements.slice(0, 50).map((row) => <li key={row._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span><strong>{row.creditor}</strong> · {t(row.kind === "loan" ? "debts.loan" : "debts.repayment")}</span><span className="num">{money(row.amountUSD)} · {formatDate(row.at)}</span></li>)}</ul>}
        {overview.movements.length > 50 && <p className="text-sm text-gray-500">{t("exports.seePdf", { count: overview.movements.length })}</p>}
      </div>}
    </section>

    {canDo(user, "/remboursements", "create") && <form onSubmit={createCreditor} className="card">
      <div className="card-header"><h2 className="section-title">{t("debts.newCreditor")}</h2></div>
      <div className="card-body grid sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
        <div className="field">
          <label htmlFor="creditor-name" className="field-label">{t("debts.name")} <span className="req" aria-hidden="true">*</span></label>
          <input id="creditor-name" required className="input" placeholder={t("debts.namePlaceholder")} value={form.name} onChange={e => setForm({...form, name:e.target.value})}/>
        </div>
        <div className="field">
          <label htmlFor="creditor-type" className="field-label">{t("debts.type")}</label>
          <select id="creditor-type" className="input" value={form.type} onChange={e => setForm({...form, type:e.target.value})}><option value="person">{t("debts.types.person")}</option><option value="bank">{t("debts.types.bank")}</option><option value="company">{t("debts.types.company")}</option></select>
        </div>
        <div className="field">
          <label htmlFor="creditor-phone" className="field-label">{t("debts.phone")}</label>
          <input id="creditor-phone" type="tel" className="input" placeholder="+243 …" value={form.phone} onChange={e => setForm({...form, phone:e.target.value})}/>
        </div>
        <div className="field">
          <label htmlFor="creditor-address" className="field-label">{t("debts.address")}</label>
          <input id="creditor-address" className="input" placeholder={t("debts.address")} value={form.address} onChange={e => setForm({...form, address:e.target.value})}/>
        </div>
        <button className="btn btn-primary"><Plus aria-hidden="true" />{t("debts.add")}</button>
      </div>
    </form>}

    <div className="grid lg:grid-cols-3 gap-5 items-start">
      <section className="card overflow-hidden" aria-labelledby="creditors-title">
        <div className="card-header"><h2 id="creditors-title" className="section-title">{t("debts.creditors")}</h2><span className="badge num">{creditors.length}</span></div>
        {creditors.length === 0
          ? <EmptyState title={t("debts.noCreditor")} icon={<Landmark aria-hidden="true" />}>{t("debts.noCreditorHint")}</EmptyState>
          : <ul className="divide-y divide-gray-100">{creditors.map(c => <li key={c._id}><button type="button" onClick={() => void loadHistory(c._id).catch(failed)} aria-pressed={selected===c._id} className={`w-full text-left px-5 py-3.5 transition-colors hover:bg-gray-50 ${selected===c._id?"bg-blue-50":""}`}>
              <div className="font-semibold text-sm flex items-center gap-2">{c.name} {!c.isActive && <span className="badge badge-danger">{t("debts.archived")}</span>}</div>
              <div className="text-xs text-gray-600 num mt-0.5">{t("debts.creditorLine", { debt: money(c.remainingBalance), borrowed: money(c.totalBorrowed) })}</div>
            </button></li>)}</ul>}
      </section>
      <div className="lg:col-span-2 space-y-5">
        {!selected && <div className="card"><EmptyState title={t("debts.selectCreditor")} icon={<Landmark aria-hidden="true" />}>{t("debts.selectCreditorHint")}</EmptyState></div>}
        {selected && canDo(user, "/remboursements", "loan") && <form onSubmit={addLoan} className="card">
          <div className="card-header"><h2 className="section-title">{t("debts.newLoan")}</h2></div>
          <div className="card-body grid sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
            <div className="field">
              <label htmlFor="loan-amount" className="field-label">{t("debts.amount")} <span className="req" aria-hidden="true">*</span></label>
              <input id="loan-amount" required type="number" inputMode="decimal" min="0.01" step="0.01" className="input num" placeholder="0,00" value={loan.enteredAmount} onChange={e=>setLoan({...loan,enteredAmount:e.target.value})}/>
            </div>
            <div className="field">
              <label htmlFor="loan-currency" className="field-label">{t("debts.currency")}</label>
              <select id="loan-currency" className="input" value={loan.enteredCurrency} onChange={e=>setLoan({...loan,enteredCurrency:e.target.value})}><option>USD</option><option>FC</option></select>
            </div>
            <div className="field">
              <label htmlFor="loan-rate" className="field-label">{t("debts.rate")} {loan.enteredCurrency==="FC" && <span className="req" aria-hidden="true">*</span>}</label>
              <input id="loan-rate" required={loan.enteredCurrency==="FC"} type="number" inputMode="decimal" className="input num" placeholder={t("rate.newRatePlaceholder")} value={loan.exchangeRate} onChange={e=>setLoan({...loan,exchangeRate:e.target.value})}/>
            </div>
            <div className="field">
              <label htmlFor="loan-date" className="field-label">{t("debts.loanDate")}</label>
              <input id="loan-date" type="date" className="input" value={loan.borrowedAt} onChange={e=>setLoan({...loan,borrowedAt:e.target.value})}/>
            </div>
            <div className="field">
              <label htmlFor="loan-reference" className="field-label">{t("debts.reference")}</label>
              <input id="loan-reference" className="input" placeholder={t("debts.reference")} value={loan.reference} onChange={e=>setLoan({...loan,reference:e.target.value})}/>
            </div>
            <button className="btn btn-success">{t("debts.saveLoan")}</button>
          </div>
        </form>}
        {history && <section className="card" aria-labelledby="creditor-history-title">
          <div className="card-header"><h2 id="creditor-history-title" className="section-title">{t("debts.historyOf", { name: history.creditor.name })}</h2></div>
          <div className="card-body space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="metric-card"><span className="metric-label">{t("debts.borrowed")}</span><span className="metric-value">{money(history.reconciliation.borrowed)}</span></div>
              <div className="metric-card"><span className="metric-label">{t("debts.repaid")}</span><span className="metric-value">{money(history.reconciliation.repaid)}</span></div>
              <div className="metric-card"><span className="metric-label">{t("debts.balance")}</span><span className="metric-value">{money(history.reconciliation.storedOutstanding)}</span></div>
            </div>
            <ul className="space-y-2 num">
              {history.loans.map((x)=><li key={x._id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-green-200 bg-green-50 text-sm"><span className="font-medium text-green-800">{t("debts.loan")}</span><span>{money(x.amountUSD)} · {formatDate(x.borrowedAt)}</span></li>)}
              {history.repayments.map((x)=><li key={x._id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-sm"><span className="font-medium text-amber-800">{t("debts.repayment")}</span><span>{money(x.amountUSD)} · {t(`expenses.status.${x.status}`, { defaultValue: x.status })}</span></li>)}
              {!history.loans.length && !history.repayments.length && <li className="text-sm text-gray-500">{t("debts.noMovement")}</li>}
            </ul>
          </div>
        </section>}
      </div>
    </div>
  </div>;
}
