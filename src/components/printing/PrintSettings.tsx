import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { useTranslation } from "react-i18next";
import { renderPrintHtml } from "../../printing/printDocument";
import {
  DEFAULT_PRINT_PREFERENCES,
  loadPrintPreferences,
  normalizePrintPreferences,
  PRINT_LIMITS,
  savePrintPreferences,
  type PrintPreferences,
} from "../../printing/printPreferences";
import { renderQr } from "../../printing/receiptQr";
import type { ShopIdentity } from "../../printing/receiptParts";
import { buildSaleDocument } from "../../printing/saleDocuments";
import { usePrintJob } from "../../printing/usePrintJob";
import { formatNowGMT2 } from "../../utils/dateUtils";
import PrintStatus from "./PrintStatus";

// Same length as a real token, so the test QR has the same density, but
// refused by the payment and exit scanners.
const TEST_QR = `TEST:${"0".repeat(43)}`;

const NUMBER_FIELDS = ["printableWidth", "margin", "qrSize"] as const;

/** Receipt layout preferences of this device, with a live preview and a test print. */
export default function PrintSettings({ shop }: { shop: ShopIdentity & { receiptFooter: string } }) {
  const { t } = useTranslation();
  const [preferences, setPreferences] = useState<PrintPreferences>(loadPrintPreferences);
  // Typed text is kept as is while editing; it is bounded when leaving the field.
  const [drafts, setDrafts] = useState<Partial<Record<(typeof NUMBER_FIELDS)[number], string>>>({});
  const [storageFailed, setStorageFailed] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const { state, busy, run } = usePrintJob();

  const update = (change: Partial<PrintPreferences>) => {
    const next = normalizePrintPreferences({ ...preferences, ...change });
    setPreferences(next);
    setStorageFailed(!savePrintPreferences(next));
  };
  const commit = (field: (typeof NUMBER_FIELDS)[number]) => {
    const draft = drafts[field];
    setDrafts((current) => ({ ...current, [field]: undefined }));
    if (draft) update({ [field]: Number(draft) });
  };

  const buildTest = async (selection: PrintPreferences["saleDocuments"]) =>
    buildSaleDocument(t, {
      ...shop,
      customerName: t("printing.settings.sampleCustomer"),
      items: [
        { name: t("printing.settings.sampleItem"), quantity: 2, total: 25, priceUSD: 12.5, priceFC: 35625 },
        { name: t("printing.settings.sampleLongItem"), quantity: 1, total: 7.25, priceUSD: 7.25, priceFC: 20663 },
      ],
      subtotal: 32.25,
      total: 32.25,
      paymentMethod: "cash",
      salesPerson: "Test",
      date: formatNowGMT2(),
      receiptNumber: "TEST-0000",
    }, await renderQr(TEST_QR), selection, preferences, t("printing.settings.testNotice"));

  const { shopName, shopAddress, shopNumber, shopRegistration, receiptFooter } = shop;
  useEffect(() => {
    let current = true;
    void buildTest("receipt").then((source) => { if (current) setPreviewHtml(renderPrintHtml(source, preferences)); });
    return () => { current = false; };
    // buildTest only depends on the values listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, preferences, shopName, shopAddress, shopNumber, shopRegistration, receiptFooter]);

  const limits = PRINT_LIMITS[preferences.paperWidth];
  const bounds = { printableWidth: limits.printableWidth, margin: PRINT_LIMITS.margin, qrSize: limits.qrSize };

  return (
    <section className="card" aria-labelledby="print-settings-title">
      <div className="card-header">
        <div>
          <h2 id="print-settings-title" className="section-title flex items-center gap-2"><Printer className="w-5 h-5" aria-hidden="true" />{t("printing.settings.title")}</h2>
          <p className="field-hint">{t("printing.settings.subtitle")}</p>
        </div>
      </div>
      <div className="card-body grid gap-4">
        <label className="field">
          <span className="field-label">{t("printing.settings.saleDocuments")}</span>
          <select className="input" value={preferences.saleDocuments} onChange={(event) => update({ saleDocuments: event.target.value as PrintPreferences["saleDocuments"] })}>
            {(["both", "receipt", "stub"] as const).map((value) => <option key={value} value={value}>{t(`printing.documents.${value}`)}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t("printing.settings.separation")}</span>
          <select className="input" value={preferences.separation} onChange={(event) => update({ separation: event.target.value as PrintPreferences["separation"] })}>
            <option value="page">{t("printing.settings.separationPage")}</option>
            <option value="jobs">{t("printing.settings.separationJobs")}</option>
          </select>
          <span className="field-hint">{t("printing.settings.separationHint")}</span>
        </label>
        <label className="field">
          <span className="field-label">{t("printing.settings.pageLength")}</span>
          <select className="input" value={preferences.pageLength} onChange={(event) => update({ pageLength: event.target.value as PrintPreferences["pageLength"] })}>
            <option value="driver">{t("printing.settings.pageLengthDriver")}</option>
            <option value="fit">{t("printing.settings.pageLengthFit")}</option>
          </select>
          <span className="field-hint">{t("printing.settings.pageLengthHint")}</span>
        </label>
        <div className="form-row">
          <label className="field">
            <span className="field-label">{t("printing.settings.paperWidth")}</span>
            <select className="input" value={preferences.paperWidth}
              onChange={(event) => update({ paperWidth: Number(event.target.value) as PrintPreferences["paperWidth"], printableWidth: undefined, qrSize: undefined })}>
              <option value={80}>80 mm</option>
              <option value={58}>58 mm</option>
            </select>
          </label>
          {NUMBER_FIELDS.map((field) => (
            <label className="field" key={field}>
              <span className="field-label">{t(`printing.settings.${field}`)}</span>
              <input className="input num" type="number" step="0.5" min={bounds[field].min} max={bounds[field].max}
                value={drafts[field] ?? String(preferences[field])}
                onChange={(event) => setDrafts((current) => ({ ...current, [field]: event.target.value }))}
                onBlur={() => commit(field)} />
            </label>
          ))}
        </div>
        <p className="field-hint">{t("printing.settings.widthHint")}</p>
        {storageFailed && <div className="alert alert-warning" role="alert">{t("printing.settings.storageFailed")}</div>}

        <div className="field">
          <span className="field-label">{t("printing.settings.preview")}</span>
          <iframe title={t("printing.settings.preview")} srcDoc={previewHtml} sandbox="allow-same-origin"
            style={{ width: `${preferences.paperWidth + 6}mm`, maxWidth: "100%", height: "150mm", border: "1px solid #ccc", background: "#fff" }} />
        </div>

        <PrintStatus state={state} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run("test", () => buildTest(preferences.saleDocuments))}>
            <Printer aria-hidden="true" />{t("printing.settings.test")}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => { setDrafts({}); update(DEFAULT_PRINT_PREFERENCES); }}>
            {t("printing.settings.reset")}
          </button>
        </div>
        <p className="field-hint">{t("printing.settings.driverHint")}</p>
      </div>
    </section>
  );
}
