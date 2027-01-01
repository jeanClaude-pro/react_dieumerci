import React, { useEffect, useState, useRef } from "react";
import PageHeader from "../components/ui/PageHeader";
import ExchangeRateChip from "../components/ui/ExchangeRateChip";
import { formatReceiptDateGMT2 } from "../utils/dateUtils";
import { useAuth } from "../hooks/useAuth";
import { AlertTriangle, CheckCircle2, CircleArrowDown, DollarSign, RefreshCw, FileText, User, Calculator } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatFC, formatUSD } from "../i18n/format";
import { activeLocale } from "../i18n/translate";
import { serverMessage } from "../i18n/serverMessages";
import { entryCategoryLabel, entrySourceLabel, uiPaymentLabel } from "../utils/entryLabels";
import { serverUrl } from "../utils/constants";
import { createAttemptKey } from "../lib/attemptKey";
import { createAmountSnapshot, type AmountSnapshot } from "../utils/salePricing";
import { apiRequest } from "../lib/api";
import PrintStatus from "../components/printing/PrintStatus";
import { buildEntryDocument, type EntryPrintData } from "../printing/cashDocuments";
import { entryPdf } from "../printing/receiptPdf";
import { createEntryQr, createReferenceQr } from "../printing/receiptQr";
import { useShop } from "../printing/shop";
import { useReceiptPdf } from "../printing/useReceiptPdf";
import { usePrintJob } from "../printing/usePrintJob";

interface Entry {
  _id: string;
  entryId: string;
  amount: number;
  source: string;
  category: string;
  paymentMethod: string;
  description: string;
  receivedFrom: {
    name: string;
    phone: string;
    email: string;
  };
  createdBy: {
    _id: string;
    username: string;
  };
  createdAt: string;
  status: string;
}

interface EntryReceiptData {
  /** Code of the two papers, given by the server. */
  receiptToken?: string;
  date: string;
  amount: number;
  enteredAmount: number;
  enteredCurrency: "USD" | "FC";
  amountUSD: number;
  source: string;
  category: string;
  paymentMethod: string;
  description: string;
  receivedFrom: { name: string; phone: string; email: string };
  agent: string;
  receiptNumber: string;
  stubNumber: string;
  exchangeRate?: number;
}

interface ExchangeRate {
  rate: number;
  effectiveFrom: string;
  lastUpdated: string;
}

const API_BASE = serverUrl;

type UiPayment = "cash" | "mpesa" | "card" | "bank" | "other";

// Payment method normalization function (matches your route)
function uiToModelPayment(pm: UiPayment): "cash" | "card" | "transfer" | "other" {
  if (pm === "cash") return "cash";
  if (pm === "card") return "card";
  if (pm === "mpesa" || pm === "bank") return "transfer";
  return "other";
}

// Safe JSON parser to handle HTML errors
async function readJsonSafe(res: Response) {
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  const text = await res.text();
  return { __nonJson: true, text };
}

/** The amounts of the recorded entry, those the server gave. */
const recordedAmounts = (data: Partial<AmountSnapshot>): Partial<AmountSnapshot> => Object.fromEntries(
  (["enteredAmount", "enteredCurrency", "amountUSD", "amountFC", "exchangeRate"] as const).filter((key) => data[key] != null).map((key) => [key, data[key]]),
);

export default function Entry() {
  const { t } = useTranslation();
  const [submitting, setSubmitting] = useState(false);
  const [receiptData, setReceiptData] = useState<EntryReceiptData | null>(null);
  const [exchangeRate, setExchangeRate] = useState<ExchangeRate | null>(null);
  const [loadingRate, setLoadingRate] = useState(true);
  const { state: printState, busy: printBusy, run: runPrintJob } = usePrintJob();
  const pdf = useReceiptPdf();
  const shop = useShop();
  const submittingRef = useRef(false);
  const [attempt] = useState(createAttemptKey);

  const { user: currentUser } = useAuth();

  const [form, setForm] = useState({
    amount: "",
    amountInFC: "",
    source: "",
    category: "",
    paymentMethod: "cash" as UiPayment,
    description: "",
    receivedFromName: "",
    receivedFromPhone: "",
    receivedFromEmail: "",
    currencyMode: "usd" as "usd" | "fc"
  });

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Sources prédéfinies
  const sources = [
    "Paiement Client",
    "Dépôt Bancaire",
    "Reçu d'Espèces",
    "Remboursement Prêt",
    "Investissement",
    "Revenue Divers",
    "Transfert Mobile",
    "Autre Source"
  ];

  // Catégories prédéfinies
  const categories = [
    "Revenue Ventes",
    "Dépôt Espèces",
    "Remboursement",
    "Prêt",
    "Investissement",
    "Revenue Divers",
    "Autre Catégorie"
  ];

  // Load exchange rate
  const loadExchangeRate = async () => {
    try {
      setLoadingRate(true);
      const response = await fetch(`${API_BASE}/exchange-rates/current`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem("token") || ""}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setExchangeRate(data);
      } else {
        console.warn('Failed to load exchange rate');
      }
    } catch (error) {
      console.error('Error loading exchange rate:', error);
    } finally {
      setLoadingRate(false);
    }
  };

  useEffect(() => {
    loadExchangeRate();
  }, []);

  // Calculate USD amount when FC amount changes
  useEffect(() => {
    if (form.currencyMode === "fc" && form.amountInFC && exchangeRate) {
      const fcAmount = parseFloat(form.amountInFC) || 0;
      const usdAmount = fcAmount / exchangeRate.rate;
      setForm(prev => ({
        ...prev,
        amount: usdAmount.toFixed(2)
      }));
    }
  }, [form.amountInFC, form.currencyMode, exchangeRate]);

  // Calculate FC amount when USD amount changes
  useEffect(() => {
    if (form.currencyMode === "usd" && form.amount && exchangeRate) {
      const usdAmount = parseFloat(form.amount) || 0;
      const fcAmount = usdAmount * exchangeRate.rate;
      setForm(prev => ({
        ...prev,
        amountInFC: Math.round(fcAmount).toString()
      }));
    }
  }, [form.amount, form.currencyMode, exchangeRate]);

  const enteredAmount = Number(form.currencyMode === "fc" ? form.amountInFC : form.amount);
  const isFormValid =
    Number.isFinite(enteredAmount) && enteredAmount > 0 &&
    (form.currencyMode !== "fc" || (Number.isFinite(exchangeRate?.rate) && (exchangeRate?.rate ?? 0) > 0)) &&
    form.source.trim() !== "" && 
    form.category.trim() !== "" && 
    form.receivedFromName.trim() !== "" &&
    form.receivedFromPhone.trim() !== "";

  function handleChange(
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  }

  // Toggle between USD and FC input modes
  const toggleCurrencyMode = () => {
    setForm(prev => ({
      ...prev,
      currencyMode: prev.currencyMode === "usd" ? "fc" : "usd",
      amount: "",
      amountInFC: ""
    }));
  };

  const formatFc = (amount: number) => formatFC(amount);
  const formatCurrency = (amount: number) => formatUSD(amount);
  const enteredAmountText = (data: EntryReceiptData) => data.enteredCurrency === "FC"
    ? `${data.enteredAmount.toLocaleString(activeLocale())} FC`
    : `$${data.enteredAmount.toFixed(2)}`;

  const printData = (data: EntryReceiptData): EntryPrintData => ({
    shop,
    date: data.date,
    receiptNumber: data.receiptNumber,
    receivedFrom: data.receivedFrom,
    description: data.description,
    source: entrySourceLabel(t, data.source),
    category: entryCategoryLabel(t, data.category),
    paymentMethod: uiPaymentLabel(t, data.paymentMethod),
    amount: enteredAmountText(data),
    usdEquivalent: data.enteredCurrency === "FC" ? `$${data.amountUSD.toFixed(2)}` : undefined,
    agent: data.agent,
    footer: [shop.receiptFooter || t("receipt.entrySaved"), t("receipt.keepAsProof")],
  });

  /** The client's paper and the cashier's one: the same code, scanned once by the cashier supervisor. */
  const printEntry = (data: EntryReceiptData, kinds: Array<"receipt" | "stub">) =>
    runPrintJob(`entry:${data.receiptNumber}:${kinds.join("+")}`, async () =>
      buildEntryDocument(t, printData(data), kinds, "cashier", data.receiptToken ? await createEntryQr(data.receiptToken) : await createReferenceQr(data.receiptNumber), Boolean(data.receiptToken)));

  const sendEntryPDF = (data: EntryReceiptData) => pdf.send(async () => entryPdf(t, printData(data), await createReferenceQr(data.receiptNumber)));

  async function handleEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!isFormValid || submittingRef.current) return;

    submittingRef.current = true;
    setSubmitting(true);
    setMessage(null);
    setError(null);

    try {
      // Convert payment method to match backend model
      const normalizedPaymentMethod = uiToModelPayment(form.paymentMethod);
      const amountSnapshot = createAmountSnapshot(
        parseFloat(form.currencyMode === "fc" ? form.amountInFC : form.amount),
        form.currencyMode === "fc" ? "FC" : "USD",
        exchangeRate?.rate
      );

      const body = {
        amount: amountSnapshot.amountUSD,
        ...amountSnapshot,
        source: form.source,
        category: form.category,
        paymentMethod: normalizedPaymentMethod,
        description: form.description,
        receivedFrom: {
          name: form.receivedFromName,
          phone: form.receivedFromPhone,
          email: form.receivedFromEmail || "",
        }
      };

      const res = await apiRequest("entries", {
        method: "POST",
        headers: { "X-Idempotency-Key": attempt.for(body) },
        body: JSON.stringify(body),
      });

      // Use safe JSON parser to handle HTML errors
      const data = await readJsonSafe(res);
      
      if (!res.ok) {
        if (data?.code === "RATE_CHANGED") await loadExchangeRate();
        throw new Error(serverMessage(data?.error || data?.message || data?.text, t("entry.failedStatus", { status: res.status })));
      }

      attempt.done();
      // Get the entry ID from the API response
      const entryId = data.entryId || data._id;
      
      // Enhanced receipt data
      const newReceiptData = {
        // What the server recorded, not what the page had.
        ...amountSnapshot,
        ...recordedAmounts(data),
        amount: data.amountUSD ?? amountSnapshot.amountUSD,
        source: form.source,
        category: form.category,
        paymentMethod: form.paymentMethod, // Keep UI payment method for display
        description: form.description,
        receivedFrom: {
          name: form.receivedFromName,
          phone: form.receivedFromPhone,
          email: form.receivedFromEmail,
        },
        agent: currentUser?.username || "Agent",
        date: formatReceiptDateGMT2(data.createdAt),
        receiptNumber: entryId,
        receiptToken: typeof data.receiptToken === "string" ? data.receiptToken : undefined,
        stubNumber: entryId,
        exchangeRate: exchangeRate?.rate
      };

      setReceiptData(newReceiptData);

      // Reset form
      setForm({
        amount: "",
        amountInFC: "",
        source: "",
        category: "",
        paymentMethod: "cash",
        description: "",
        receivedFromName: "",
        receivedFromPhone: "",
        receivedFromEmail: "",
        currencyMode: "usd"
      });

      setMessage(t("entry.success", { id: entryId }));
      void printEntry(newReceiptData, ["receipt", "stub"]);
    } catch (e) {
      console.error("Error creating entry:", e);
      setError(e instanceof Error && e.message ? e.message : t("entry.failed"));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="page page-narrow cash-form-page">
      <PageHeader
        eyebrow={t("nav.sections.cash")}
        icon={<CircleArrowDown aria-hidden="true" />}
        title={t("entry.title")}
        description={t("entry.subtitle")}
        actions={<ExchangeRateChip loading={loadingRate} rate={exchangeRate} />}
      />

      {message && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 aria-hidden="true" /><span>{message} <a href="/entryhistory" className="underline">{t("entry.seeHistory")}</a></span>
          {receiptData && (
            <span className="flex gap-2 ml-auto">
              <button type="button" disabled={printBusy} onClick={() => void printEntry(receiptData, ["receipt"])} className="underline">{t("entry.reprintReceipt")}</button>
              <button type="button" disabled={printBusy} onClick={() => void printEntry(receiptData, ["stub"])} className="underline">{t("entry.reprintStub")}</button>
              <button type="button" disabled={pdf.busy} onClick={() => void sendEntryPDF(receiptData)} className="underline">{t("receiptPdf.send")}</button>
            </span>
          )}
        </div>
      )}
      {message && <PrintStatus state={printState} />}
      {error && <div className="alert alert-danger" role="alert"><AlertTriangle aria-hidden="true" /><span>{error}</span></div>}

      <form onSubmit={handleEntry} className="card cash-form">
        <div className="card-body cash-form-body">
          <fieldset className="form-section">
            <legend><DollarSign aria-hidden="true" className="inline-icon" />{t("entry.sectionMoney")}</legend>
            <div className="form-row">
              <div className="field">
                <div className="field-label-row">
                  <span className="field-label">{t("sortie.amount")} ({form.currencyMode === "usd" ? "USD" : "FC"}) *</span>
                  <button type="button" onClick={toggleCurrencyMode} className="btn btn-ghost btn-sm">
                    <Calculator aria-hidden="true" />{form.currencyMode === "usd" ? "USD → FC" : "FC → USD"}
                  </button>
                </div>
                {form.currencyMode === "usd" ? (
                  <input aria-label={`${t("sortie.amount")} *`} className="input num" type="number" step="0.01" name="amount" value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder={t("entry.amountUsdPlaceholder")} min="0.01" required />
                ) : (
                  <input aria-label={`${t("sortie.amount")} *`} className="input num" type="number" name="amountInFC" value={form.amountInFC}
                    onChange={(e) => setForm({ ...form, amountInFC: e.target.value })} placeholder={t("entry.amountFcPlaceholder")} min="1" required />
                )}
                {form.amount && form.currencyMode === "usd" && exchangeRate && <span className="field-hint num">≈ {formatFc(parseFloat(form.amount) * exchangeRate.rate)}</span>}
                {form.amountInFC && form.currencyMode === "fc" && exchangeRate && <span className="field-hint num">≈ {formatCurrency(parseFloat(form.amountInFC) / exchangeRate.rate)}</span>}
              </div>
              <label className="field">
                <span className="field-label">{t("sortie.paymentMethod")} *</span>
                <select className="input" name="paymentMethod" value={form.paymentMethod} onChange={handleChange} required>
                  {(["cash", "mpesa", "bank", "card", "other"] as const).map((value) => <option key={value} value={value}>{uiPaymentLabel(t, value)}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t("entry.source")} *</span>
                <select className="input" name="source" value={form.source} onChange={handleChange} required>
                  <option value="">{t("entry.selectSource")}</option>
                  {sources.map((source) => <option key={source} value={source}>{entrySourceLabel(t, source)}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t("entry.category")} *</span>
                <select className="input" name="category" value={form.category} onChange={handleChange} required>
                  <option value="">{t("entry.selectCategory")}</option>
                  {categories.map((category) => <option key={category} value={category}>{entryCategoryLabel(t, category)}</option>)}
                </select>
              </label>
            </div>
            <label className="field">
              <span className="field-label">{t("entry.description")} {t("common.optional")}</span>
              <textarea className="input" name="description" value={form.description} onChange={handleChange} placeholder={t("entry.descriptionPlaceholder")} rows={2} />
            </label>
          </fieldset>

          <fieldset className="form-section">
            <legend><User aria-hidden="true" className="inline-icon" />{t("entry.sectionSender")}</legend>
            <div className="form-row">
              <label className="field">
                <span className="field-label">{t("entry.senderName")} *</span>
                <input className="input" type="text" name="receivedFromName" value={form.receivedFromName} onChange={handleChange} placeholder={t("entry.senderNamePlaceholder")} required />
              </label>
              <label className="field">
                <span className="field-label">{t("entry.senderPhone")} *</span>
                <input className="input" type="tel" name="receivedFromPhone" value={form.receivedFromPhone} onChange={handleChange} placeholder={t("entry.senderPhonePlaceholder")} required />
              </label>
            </div>
            <label className="field">
              <span className="field-label">{t("entry.senderEmail")} {t("common.optional")}</span>
              <input className="input" type="email" name="receivedFromEmail" value={form.receivedFromEmail} onChange={handleChange} placeholder={t("entry.senderEmailPlaceholder")} />
            </label>
          </fieldset>
          {!isFormValid && <p className="field-hint">{t("entry.requiredHint")}</p>}
        </div>
        <footer className="dialog-foot">
          <button type="submit" disabled={!isFormValid || submitting} className="btn btn-primary btn-lg">
            {submitting ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <FileText aria-hidden="true" />}
            {submitting ? t("common.saving") : t("entry.submit")}
          </button>
        </footer>
      </form>

      {/* Hidden receipt container */}
    </div>
  );
}
