import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { activeLocale } from "../../i18n/translate";
import { businessDate } from "../../utils/businessTimeframe";
import {
  calendarDays, describePeriod, movePeriod, periodRangeOf, shiftDate, shiftMonth,
  type PeriodRange, type PeriodSelection, type PeriodUnit,
} from "../../utils/dashboardPeriod";
import Dialog from "../ui/Dialog";

const UNITS: PeriodUnit[] = ["day", "week", "month", "year"];
const YEARS_SHOWN = 12;

const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);
const write = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(activeLocale(), { ...options, timeZone: "UTC" }).format(dateOf(day));

/** What the button says: the day, the dates of the week, the month or the year. */
function labelOf(unit: PeriodUnit, range: PeriodRange): string {
  if (unit === "month") return write(range.from, { month: "long", year: "numeric" });
  if (unit === "year") return range.from.slice(0, 4);
  return describePeriod(range);
}

/** The calendar itself: days (or whole weeks), months, years. Nothing in the future. */
function Calendar({ unit, range, onPick }: { unit: PeriodUnit; range: PeriodRange | null; onPick: (date: string) => void }) {
  const { t } = useTranslation();
  const today = businessDate();
  const start = range?.from ?? today;
  const [month, setMonth] = useState(start.slice(0, 7));
  const year = Number(month.slice(0, 4));
  const thisYear = Number(today.slice(0, 4));
  const byDay = unit === "day" || unit === "week";

  const head = (label: string, back: () => void, next: () => void, last: boolean) => (
    <div className="calendar-head">
      <button type="button" className="btn btn-ghost btn-icon" aria-label={t("common.previous")} onClick={back}><ChevronLeft aria-hidden="true" /></button>
      <strong aria-live="polite">{label}</strong>
      <button type="button" className="btn btn-ghost btn-icon" aria-label={t("common.next")} disabled={last} onClick={next}><ChevronRight aria-hidden="true" /></button>
    </div>
  );

  if (byDay) {
    const days = calendarDays(month);
    // The whole week is the choice, even its days still to come.
    const end = range && unit === "week" ? shiftDate(range.from, 6) : range?.to ?? "";
    return (
      <>
        {head(write(`${month}-01`, { month: "long", year: "numeric" }), () => setMonth(shiftMonth(month, -1)), () => setMonth(shiftMonth(month, 1)), month >= today.slice(0, 7))}
        <div className={`calendar-days is-${unit}`}>
          {days.slice(0, 7).map((day) => <span key={day} className="calendar-weekday" aria-hidden="true">{write(day, { weekday: "short" }).slice(0, 2)}</span>)}
          {days.map((day) => {
            const chosen = day >= start && day <= end;
            return (
              <button key={day} type="button" disabled={day > today} aria-pressed={chosen} aria-label={write(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                className={`calendar-day ${chosen ? "is-chosen" : ""} ${day === today ? "is-today" : ""} ${day.slice(0, 7) === month ? "" : "is-outside"}`} onClick={() => onPick(day)}>
                {Number(day.slice(8))}
              </button>
            );
          })}
        </div>
      </>
    );
  }
  if (unit === "month") {
    return (
      <>
        {head(String(year), () => setMonth(`${year - 1}-01`), () => setMonth(`${year + 1}-01`), year >= thisYear)}
        <div className="calendar-cells">
          {Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`).map((one) => (
            <button key={one} type="button" disabled={one > today.slice(0, 7)} aria-pressed={one === start.slice(0, 7)} aria-label={write(`${one}-01`, { month: "long", year: "numeric" })}
              className={`calendar-cell ${one === start.slice(0, 7) ? "is-chosen" : ""}`} onClick={() => onPick(`${one}-01`)}>{write(`${one}-01`, { month: "short" })}</button>
          ))}
        </div>
      </>
    );
  }
  return (
    <div className="calendar-cells">
      {Array.from({ length: YEARS_SHOWN }, (_, index) => String(thisYear - YEARS_SHOWN + 1 + index)).reverse().map((one) => (
        <button key={one} type="button" aria-pressed={one === start.slice(0, 4)} className={`calendar-cell ${one === start.slice(0, 4) ? "is-chosen" : ""}`} onClick={() => onPick(`${one}-01-01`)}>{one}</button>
      ))}
    </div>
  );
}

/**
 * The calendar of every module: a day, a week, a month or a year, the current
 * day on opening. `all` adds "Tout" where a list also makes sense without dates.
 */
export default function PeriodPicker({ value, onChange, range, className = "", all = false }: {
  value: PeriodSelection;
  onChange: (next: PeriodSelection) => void;
  range: PeriodRange | null;
  className?: string;
  all?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const units = all ? [...UNITS, "all" as const] : UNITS;
  const dated = value.unit !== "all";
  const current = !value.date;
  const pick = (date: string) => {
    // The period of today stays "the current one", also after midnight.
    const chosen = periodRangeOf({ unit: value.unit, date });
    const now = periodRangeOf({ unit: value.unit, date: "" });
    onChange({ unit: value.unit, date: chosen?.from === now?.from ? "" : date });
    setOpen(false);
  };
  return (
    <div className={`period-picker ${className}`}>
      <div className="segmented period-units" role="radiogroup" aria-label={t("period.label")}>
        {units.map((unit) => (
          <button key={unit} type="button" role="radio" aria-checked={value.unit === unit} onClick={() => onChange({ ...value, unit })}>{t(`period.units.${unit}`)}</button>
        ))}
      </div>
      {dated && (
        <div className="period-nav">
          <button type="button" className="btn btn-secondary btn-icon" aria-label={t("period.before")} onClick={() => onChange(movePeriod(value, -1))}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" className="btn btn-secondary period-date" aria-haspopup="dialog" aria-label={t("period.choose", { period: range ? labelOf(value.unit, range) : "" })} onClick={() => setOpen(true)}>
            <CalendarDays aria-hidden="true" /><span aria-live="polite">{range ? labelOf(value.unit, range) : t("period.invalidShort")}</span>
          </button>
          <button type="button" className="btn btn-secondary btn-icon" aria-label={t("period.after")} disabled={current} onClick={() => onChange(movePeriod(value, 1))}><ChevronRight aria-hidden="true" /></button>
          {!(current && value.unit === "day") && <button type="button" className="btn btn-ghost period-today" onClick={() => onChange({ unit: "day", date: "" })}>{t("period.today")}</button>}
        </div>
      )}
      {open && (
        <Dialog label={t("period.calendar")} onClose={() => setOpen(false)} dismissOnBackdrop>
          <div className="dialog-panel calendar-panel">
            <header className="dialog-head">
              <h2 className="dialog-title">{t(`period.pick.${value.unit}`)}</h2>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={t("common.close")} onClick={() => setOpen(false)}><X aria-hidden="true" /></button>
            </header>
            <div className="dialog-body"><Calendar unit={value.unit} range={range} onPick={pick} /></div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
