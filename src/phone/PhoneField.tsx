import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import Dialog from "../components/ui/Dialog";
import { countryOf, flagOf, FREQUENT, namedCountries, searchCountries, splitPhone, type NamedCountry, type PhoneParts } from "./countries";

function CountryPicker({ selected, onPick, onClose }: { selected: string; onPick: (iso: string) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const input = useRef<HTMLInputElement>(null);
  const all = namedCountries(i18n.language);
  const found = useMemo(() => searchCountries(all, deferred), [all, deferred]);
  const frequent = useMemo(() => FREQUENT.map((iso) => all.find((country) => country.iso === iso)!), [all]);
  useEffect(() => { input.current?.focus(); }, []);

  const row = (country: NamedCountry) => (
    <li key={country.iso}>
      <button type="button" className={`country-row ${country.iso === selected ? "is-selected" : ""}`} aria-pressed={country.iso === selected} onClick={() => onPick(country.iso)}>
        <span className="country-flag" aria-hidden="true">{flagOf(country.iso)}</span>
        <span className="country-name">{country.name}</span>
        <span className="country-dial num">+{country.dial}</span>
        {country.iso === selected && <Check aria-hidden="true" />}
      </button>
    </li>
  );
  return (
    <Dialog label={t("phone.chooseCountry")} onClose={onClose} dismissOnBackdrop>
      <div className="dialog-panel country-picker">
        <header className="dialog-head">
          <h2 className="dialog-title">{t("phone.chooseCountry")}</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label={t("common.close")}><X aria-hidden="true" /></button>
        </header>
        <div className="country-search">
          <div className="input-group">
            <Search aria-hidden="true" />
            <input ref={input} type="search" className="input" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t("phone.search")} placeholder={t("phone.searchPlaceholder")}
              autoComplete="off" enterKeyHint="done" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); const first = searchCountries(all, query)[0]; if (query.trim() && first) onPick(first.iso); } }} />
          </div>
        </div>
        <div className="country-list">
          {!deferred.trim() && <><h3>{t("phone.frequent")}</h3><ul>{frequent.map(row)}</ul><h3>{t("phone.all")}</h3></>}
          {found.length ? <ul>{found.map(row)}</ul> : <p className="country-none" role="status">{t("phone.none")}</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** Country code (searchable list) and national number, as one field. */
export default function PhoneField({ id, label, value, onChange, required, error, hint, autoFocus, disabled }: {
  id: string;
  label: string;
  value: PhoneParts;
  onChange: (next: PhoneParts) => void;
  required?: boolean;
  error?: string;
  hint?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [choosing, setChoosing] = useState(false);
  const number = useRef<HTMLInputElement>(null);
  const { dial } = countryOf(value.iso);
  const name = namedCountries(i18n.language).find((country) => country.iso === value.iso)?.name ?? value.iso;
  const type = (text: string) => {
    // A pasted or autofilled "+243…" also chooses the country.
    const parts = /^\s*(\+|00)/.test(text) ? splitPhone(text, value.iso) : null;
    onChange(parts ?? { ...value, national: text.replace(/[^\d\s().+-]/g, "").slice(0, 24) });
  };
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">{label}{required && " *"}</label>
      <div className={`phone-field ${error ? "is-invalid" : ""}`}>
        <button type="button" className="phone-country" onClick={() => setChoosing(true)} disabled={disabled} aria-haspopup="dialog" aria-label={t("phone.countryButton", { country: name, dial })}>
          <span className="country-flag" aria-hidden="true">{flagOf(value.iso)}</span><span className="num">+{dial}</span><ChevronDown aria-hidden="true" />
        </button>
        <input ref={number} id={id} type="tel" inputMode="tel" autoComplete="tel" placeholder={value.iso === "CD" ? "81 234 56 78" : t("phone.placeholder")} value={value.national}
          onChange={(event) => type(event.target.value)} required={required} disabled={disabled} autoFocus={autoFocus}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined} />
      </div>
      {error ? <p id={`${id}-error`} className="field-error">{error}</p> : hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
      {choosing && <CountryPicker selected={value.iso} onClose={() => setChoosing(false)}
        onPick={(iso) => { onChange({ ...value, iso }); setChoosing(false); window.setTimeout(() => number.current?.focus(), 0); }} />}
    </div>
  );
}
