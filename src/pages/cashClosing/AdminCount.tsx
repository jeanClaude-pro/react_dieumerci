import { useCallback, useEffect, useRef, useState } from "react";
import { HandCoins, Send, Vault } from "lucide-react";
import { useTranslation } from "react-i18next";
import { closingApi, type TodayState } from "../../cashClosing/api";
import { longDay } from "../../cashClosing/format";
import { useLiveRefresh } from "../../lib/live";
import DeclarationForm from "./DeclarationForm";

/**
 * Today's cash, counted by the administrator. Shown only while the day is not
 * closed, or when its count was rejected; the server accepts one closing per
 * day, whoever sends it. `version` changes when the page is refreshed.
 */
export default function AdminCount({ version, onCounted }: { version: number; onCounted: () => void }) {
  const { t } = useTranslation();
  const [state, setState] = useState<TodayState | null>(null);
  const [counting, setCounting] = useState(false);
  const sequence = useRef(0);

  // A failure is already told by the list below, which has its own retry.
  const load = useCallback(() => {
    const current = ++sequence.current;
    closingApi.today().then((next) => { if (current === sequence.current) setState(next); }).catch(() => undefined);
  }, []);
  useEffect(() => {
    load();
    const requests = sequence;
    return () => { requests.current += 1; };
  }, [load, version]);
  // Closed meanwhile by the supervisor: the whole page follows, this card included.
  useLiveRefresh(["closings"], onCounted);

  const rejected = state?.closing?.status === "rejected" && state.canResubmit;
  if (!state || (state.closing && !rejected)) return null;
  const leave = () => { setCounting(false); onCounted(); };
  const reminder = Boolean(state.receiptsToScan) && <div className="alert alert-warning" role="note"><HandCoins aria-hidden="true" /><span>
    <strong>{t("cashClosing.receiptsToScan", { count: state.receiptsToScan })}</strong> {t("cashClosing.receiptsToScanHelp")}
  </span></div>;

  if (counting) return <>
    {reminder}
    <DeclarationForm byAdmin mode={rejected ? "resubmit" : "declare"} initial={rejected ? state.closing : state.draft} businessDate={state.businessDate}
      rate={(rejected ? state.closing?.exchangeRate : state.rate?.rate) ?? null} onDone={leave} onStale={leave} onCancel={() => setCounting(false)} />
  </>;
  return (
    <section className="card closing-today" aria-labelledby="closing-today">
      <Vault aria-hidden="true" />
      <div>
        <h2 id="closing-today" className="section-title">{t(rejected ? "cashClosing.today.rejected" : "cashClosing.today.open")}</h2>
        <p className="section-help">{longDay(state.businessDate)}</p>
      </div>
      <button type="button" className="btn btn-primary" onClick={() => setCounting(true)}><Send aria-hidden="true" />{t(rejected ? "cashClosing.countAgain" : "cashClosing.today.count")}</button>
    </section>
  );
}
