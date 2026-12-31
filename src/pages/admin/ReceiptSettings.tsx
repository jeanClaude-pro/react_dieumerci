import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { PartyPopper, Save, ScrollText, Store } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import PrintSettings from "../../components/printing/PrintSettings";
import PageHeader from "../../components/ui/PageHeader";
import { ErrorState, LoadingState } from "../../components/ui/States";
import { longDay } from "../../cashClosing/format";
import { request } from "../../lib/request";
import { readShop, type PublishedShop } from "../../printing/shop";
import { festiveStatus, type FestiveMessage } from "../../utils/festiveGreeting";

const HEADER = ["shopName", "shopAddress", "shopNumber", "shopRegistration"] as const;
/** Limits of the server (routes/settings.js). */
const FESTIVE_TEXTS = { title: 40, subtitle: 40, wishes: 60, year: 10, message: 200 } as const;
const BADGE = { active: "badge-success", scheduled: "badge-info", ended: "badge-warning", off: "" } as const;
const EMPTY_FESTIVE: FestiveMessage = { enabled: false, start: "", end: "", title: "", subtitle: "", wishes: "", year: "", message: "" };

/**
 * Everything the receipts carry beside the operation itself: header, footer and
 * the message of a season with its first and last day. Published once, for
 * every receipt printed from any page.
 */
export default function ReceiptSettings() {
  const { t } = useTranslation();
  const [published, setPublished] = useState<PublishedShop | null>(null);
  const [draft, setDraft] = useState<PublishedShop | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const show = (data: Partial<PublishedShop>) => {
    const shop = readShop(data);
    const next = { ...shop, festive: { ...EMPTY_FESTIVE, ...shop.festive } };
    setPublished(next);
    setDraft(next);
  };
  const load = useCallback(() => {
    setError("");
    request<Partial<PublishedShop>>("GET", "/settings/receipt").then(({ data }) => show(data)).catch((reason: Error) => setError(reason.message));
  }, []);
  useEffect(load, [load]);

  const festive = draft?.festive ?? EMPTY_FESTIVE;
  // The preview shows the message being written, whatever its dates.
  const preview = useMemo(() => draft && { ...draft, festive: draft.festive && { ...draft.festive, start: "0000-01-01", end: "9999-12-31" } }, [draft]);

  if (!draft || !preview) {
    return <div className="page page-narrow">{error
      ? <ErrorState action={<button type="button" className="btn btn-primary" onClick={load}>{t("common.retry")}</button>}>{error}</ErrorState>
      : <LoadingState label={t("common.loading")} />}</div>;
  }

  const changed = JSON.stringify(draft) !== JSON.stringify(published);
  const badDates = festive.enabled && (!festive.start || !festive.end || festive.end < festive.start);
  const status = badDates ? "off" : festiveStatus(festive);
  const set = (change: Partial<PublishedShop>) => setDraft((current) => current && { ...current, ...change });
  const setFestive = (change: Partial<FestiveMessage>) => set({ festive: { ...festive, ...change } });

  const publish = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { festive: message, ...lines } = draft;
      // Never dated: nothing to publish about it.
      const { data } = await request<Partial<PublishedShop>>("PUT", "/settings/receipt", { ...lines, ...(message?.start && message.end ? { festive: message } : {}) });
      show(data);
      toast.success(t("receiptSettings.published"));
    } catch (reason) {
      toast.error((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page">
      <PageHeader eyebrow={t("nav.sections.steering")} icon={<ScrollText aria-hidden="true" />} title={t("receiptSettings.title")} description={t("receiptSettings.subtitle")} />
      <div className="receipt-settings">
        <form className="grid gap-4" onSubmit={(event) => void publish(event)}>
          <section className="card" aria-labelledby="festive-title">
            <header className="card-header">
              <div>
                <h2 id="festive-title" className="section-title flex items-center gap-2"><PartyPopper className="w-5 h-5" aria-hidden="true" />{t("receiptSettings.festive.title")}</h2>
                <p className="field-hint">{t("receiptSettings.festive.help")}</p>
              </div>
            </header>
            <div className="card-body grid gap-4">
              <label className="switch-row">
                <input type="checkbox" checked={festive.enabled} onChange={(event) => setFestive({ enabled: event.target.checked })} />
                <span>{t("receiptSettings.festive.enabled")}</span>
              </label>
              <p role="status"><span className={`badge ${BADGE[status]}`}>{t(`receiptSettings.festive.status.${status}`, { start: festive.start && longDay(festive.start), end: festive.end && longDay(festive.end) })}</span></p>
              {festive.enabled && <>
                <div className="form-row">
                  <label className="field"><span className="field-label">{t("receiptSettings.festive.start")} *</span>
                    <input className="input" type="date" required value={festive.start} onChange={(event) => setFestive({ start: event.target.value })} /></label>
                  <label className="field"><span className="field-label">{t("receiptSettings.festive.end")} *</span>
                    <input className="input" type="date" required value={festive.end} min={festive.start || undefined} aria-invalid={badDates || undefined} onChange={(event) => setFestive({ end: event.target.value })} /></label>
                </div>
                {badDates && <p className="field-error" role="alert">{t("receiptSettings.festive.badDates")}</p>}
                {(Object.keys(FESTIVE_TEXTS) as (keyof typeof FESTIVE_TEXTS)[]).map((field) => (
                  <label className="field" key={field}><span className="field-label">{t(`receiptSettings.festive.${field}Text`)}</span>
                    {field === "message"
                      ? <textarea className="input" rows={2} maxLength={FESTIVE_TEXTS[field]} value={festive[field]} onChange={(event) => setFestive({ [field]: event.target.value })} />
                      : <input className="input" maxLength={FESTIVE_TEXTS[field]} value={festive[field]} onChange={(event) => setFestive({ [field]: event.target.value })} />}
                  </label>
                ))}
              </>}
            </div>
          </section>

          <section className="card" aria-labelledby="receipt-lines-title">
            <header className="card-header">
              <div>
                <h2 id="receipt-lines-title" className="section-title flex items-center gap-2"><Store className="w-5 h-5" aria-hidden="true" />{t("receiptSettings.lines")}</h2>
                <p className="field-hint">{t("receiptSettings.linesHelp")}</p>
              </div>
            </header>
            <div className="card-body grid gap-4">
              {HEADER.map((field) => (
                <label className="field" key={field}><span className="field-label">{t(`receiptSettings.${field}`)}{field === "shopName" && " *"}</span>
                  <input className="input" maxLength={300} required={field === "shopName"} value={draft[field] ?? ""} onChange={(event) => set({ [field]: event.target.value })} /></label>
              ))}
              <label className="field"><span className="field-label">{t("receiptSettings.receiptFooter")}</span>
                <textarea className="input" rows={2} maxLength={300} value={draft.receiptFooter} onChange={(event) => set({ receiptFooter: event.target.value })} />
                <span className="field-hint">{t("receiptSettings.footerHint")}</span></label>
            </div>
          </section>

          <div className="save-bar">
            <span className="field-hint" role="status">{t(changed ? "receiptSettings.unsaved" : "receiptSettings.upToDate")}</span>
            <button type="submit" className="btn btn-primary btn-lg" disabled={!changed || saving || badDates}><Save aria-hidden="true" />{t(saving ? "common.saving" : "receiptSettings.publish")}</button>
          </div>
        </form>
        <PrintSettings shop={preview} />
      </div>
    </div>
  );
}
