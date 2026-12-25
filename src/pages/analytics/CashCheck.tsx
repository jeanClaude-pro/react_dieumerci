import { useState } from "react";
import { Banknote, ChevronRight, CircleCheckBig, Clock3, HandCoins, RefreshCw, Scale, TrendingDown, TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Skeleton } from "../../components/ui/States";
import type { CountedCash, CountedDay } from "../../cashClosing/api";
import { outcomeOf } from "../../cashClosing/countedCells";
import { longDay, shortDay, signedUSD } from "../../cashClosing/format";
import { formatFC, formatTimeOfDay, formatUSD } from "../../i18n/format";
import { ReviewBadge, StatusBadge } from "../cashClosing/parts";

const FIRST_DAYS = 7;
const ICONS = { balanced: CircleCheckBig, shortage: TrendingDown, surplus: TrendingUp } as const;
const closingLink = (day: CountedDay) => `/reports/cash-closing?closing=${day.id}`;

/** On the "trésorerie nette" card: the gap, one touch away from its detail. */
export function CashGapTag({ counted }: { counted: CountedCash | null }) {
  const { t } = useTranslation();
  if (!counted?.totals.days) return null;
  const gap = counted.totals.gapUSD;
  return <a href="#cash-check" className={`kpi-tag cash-gap-tag is-${outcomeOf(gap)}`}>{t("reports.cash.tag", { amount: signedUSD(gap) })}</a>;
}

function OneDay({ day }: { day: CountedDay }) {
  const { t } = useTranslation();
  const Icon = ICONS[day.outcome];
  const steps: [string, number][] = [
    ["opening", day.openingUSD], ["otherMethods", day.otherMethodsUSD], ["timing", day.timingUSD], ["rate", day.rateUSD],
  ];
  const shown = steps.filter(([, value]) => value !== 0);
  const rejected = day.status === "rejected";
  const side = day.versusNetUSD > 0 ? "above" : day.versusNetUSD < 0 ? "below" : "equal";
  const explained = Math.round((day.versusNetUSD - day.gapUSD) * 100) / 100;
  return (
    <div className="cash-check-body">
      <div className={`cash-verdict is-${rejected ? "waiting" : day.outcome}`} role="status">
        <span className="cash-verdict-icon" aria-hidden="true">{rejected ? <Clock3 /> : <Icon />}</span>
        <p className="cash-verdict-title">{rejected ? t("reports.cash.rejected") : t(`reports.cash.verdict.${day.outcome}`)}</p>
        <p className="cash-verdict-amount num">{signedUSD(day.gapUSD)}</p>
        <p className="cash-verdict-by">{t("reports.cash.countedBy", { name: day.declaredByName, time: day.submittedAt ? formatTimeOfDay(new Date(day.submittedAt)) : "—" })}</p>
        <div className="closing-badges"><StatusBadge closing={day} />{day.reviewRequired && <ReviewBadge />}</div>
      </div>
      <div className="cash-steps">
        <p className="cash-versus">
          <strong className="num">{t(`reports.cash.versus.${side}`, { amount: formatUSD(Math.abs(day.versusNetUSD)) })}</strong>
          {explained !== 0 && <span className="num">{t(day.gapUSD === 0 ? "reports.cash.versus.normal" : "reports.cash.versus.partly", { explained: signedUSD(explained), gap: signedUSD(day.gapUSD) })}</span>}
        </p>
        <dl>
          <div className="is-key"><dt>{t("reports.kpi.netCash")}</dt><dd className="num">{formatUSD(day.netCashUSD)}</dd></div>
          {shown.map(([key, value]) => (
            <div key={key}><dt>{t(`reports.cash.step.${key}`)}<small>{t(`reports.cash.step.${key}Help`)}</small></dt><dd className="num">{signedUSD(value)}</dd></div>
          ))}
          <div className="is-key"><dt>{t("reports.cash.expected")}</dt><dd className="num">{formatUSD(day.expectedUSD)}</dd></div>
          <div className="is-key"><dt>{t("reports.cash.counted")}{day.counted.fc > 0 && <small className="num">{formatUSD(day.counted.usd)} + {formatFC(day.counted.fc)}</small>}</dt><dd className="num">{formatUSD(day.countedUSD)}</dd></div>
          <div className={`is-gap is-${day.outcome}`}><dt>{t("reports.cash.gap")}</dt><dd className="num">{signedUSD(day.gapUSD)}</dd></div>
        </dl>
        {day.outcome !== "balanced" && <p className="cash-causes"><strong>{t("reports.cash.toCheck")}</strong> {t(`reports.cash.causes.${day.outcome}`)}</p>}
        {day.outcome === "surplus" && day.awaitingPayment.count > 0 && <p className="alert alert-info num">{t("reports.cash.awaiting", { count: day.awaitingPayment.count, amount: formatUSD(day.awaitingPayment.usd) })}</p>}
        {!day.openingKnown && day.outcome === "surplus" && <p className="alert alert-info">{t("cashClosing.openingUnknown")}</p>}
        {(["toHandOver", "earlierHandedOver"] as const).map((key) => day[key].count > 0 && (
          <div key={key} className="alert alert-info" role="note"><HandCoins aria-hidden="true" /><span>
            <strong className="num">{t(`cashClosing.handover.${key}`, { count: day[key].count, amount: formatUSD(day[key].usd) })}</strong> {t(`cashClosing.handover.${key}Help`)}
          </span></div>
        ))}
        {day.reviewRequired && <p className="alert alert-warning">{t("reports.cash.changed")}</p>}
      </div>
    </div>
  );
}

function ManyDays({ counted }: { counted: CountedCash }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const { totals, days } = counted;
  const outcome = totals.days ? outcomeOf(totals.gapUSD) : "waiting"; // only rejected counts
  const Icon = outcome === "waiting" ? Clock3 : ICONS[outcome];
  return (
    <div className="cash-check-body">
      <div className={`cash-verdict is-${outcome}`} role="status">
        <span className="cash-verdict-icon" aria-hidden="true"><Icon /></span>
        <p className="cash-verdict-title">{t("reports.cash.periodTitle", { count: totals.days })}</p>
        <p className="cash-verdict-amount num">{signedUSD(totals.gapUSD)}</p>
        <dl className="cash-verdict-facts">
          <div><dt>{t("reports.cash.shortages")}</dt><dd className="num">{signedUSD(totals.shortageUSD)}</dd></div>
          <div><dt>{t("reports.cash.surpluses")}</dt><dd className="num">{signedUSD(totals.surplusUSD)}</dd></div>
          <div><dt>{t("reports.cash.balancedDays")}</dt><dd className="num">{totals.balancedDays}</dd></div>
        </dl>
      </div>
      <div className="cash-days">
        <ul>
          {(all ? days : days.slice(0, FIRST_DAYS)).map((day) => (
            <li key={day.id}><Link to={closingLink(day)}>
              <span className="cash-day-main"><strong>{shortDay(day.businessDate)}</strong><small className="num">{t("reports.cash.dayLine", { net: formatUSD(day.netCashUSD), counted: formatUSD(day.countedUSD) })}</small></span>
              <span className={`cash-day-gap num is-${day.status === "rejected" ? "waiting" : day.outcome}`}>{day.status === "rejected" ? t("cashClosing.status.rejected") : signedUSD(day.gapUSD)}</span>
              <ChevronRight aria-hidden="true" />
            </Link></li>
          ))}
        </ul>
        {!all && days.length > FIRST_DAYS && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(true)}>{t("reports.cash.showDays", { count: days.length })}</button>}
        {all && counted.truncated && <Link to="/reports/cash-closing" className="btn btn-ghost btn-sm">{t("cashClosing.historyTitle")}</Link>}
      </div>
    </div>
  );
}

/**
 * The cash counted at the end of the day beside the net cash. The server computes
 * and sends every figure (jean-server/utils/countedCash.js); this only shows
 * them. `today`: nothing counted yet is normal before the evening.
 */
export default function CashCheck({ counted, failed, today, oneDay, onRetry }: {
  counted: CountedCash | null;
  failed: boolean;
  today: boolean;
  oneDay: string | null;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const day = oneDay && counted ? counted.days[0] ?? null : null;
  const empty = counted !== null && counted.days.length === 0;
  return (
    <section id="cash-check" className="card cash-check" aria-labelledby="cash-check-title" aria-busy={!counted && !failed}>
      <header className="card-header">
        <div>
          <h2 id="cash-check-title" className="section-title"><Scale aria-hidden="true" className="inline-icon" />{t("reports.cash.title")}</h2>
          <p className="section-help">{day ? longDay(day.businessDate) : t("reports.cash.help")}</p>
        </div>
        <Link to={day ? closingLink(day) : "/reports/cash-closing"} className="btn btn-secondary btn-sm">{t(day ? "cashClosing.examine" : "nav.items.cash-closing.label")}</Link>
      </header>
      {failed && !counted ? (
        <div className="cash-empty" role="alert"><Banknote aria-hidden="true" /><p>{t("reports.cash.error")}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}><RefreshCw aria-hidden="true" />{t("common.retry")}</button></div>
      ) : !counted ? (
        <div className="card-body grid gap-3" role="status" aria-label={t("common.loading")}><Skeleton className="h-24 w-full" /><Skeleton className="h-6 w-full" /><Skeleton className="h-6 w-full" /></div>
      ) : empty ? (
        <div className="cash-empty"><Clock3 aria-hidden="true" /><p><strong>{t(today ? "reports.cash.waiting" : "reports.cash.none")}</strong>{today && <span>{t("reports.cash.waitingHelp")}</span>}</p></div>
      ) : day ? <OneDay day={day} /> : <ManyDays counted={counted} />}
    </section>
  );
}
