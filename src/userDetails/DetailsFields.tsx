import { useTranslation } from "react-i18next";
import PhoneField from "../phone/PhoneField";
import { ageOn, shopToday, type DetailsErrors, type DetailsForm } from "./details";

/** The same fields when an account is created and when it is completed later. */
export default function DetailsFields({ id, value, errors, onChange, disabled, autoFocus }: {
  id: string;
  value: DetailsForm;
  errors: DetailsErrors;
  onChange: (next: DetailsForm) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const set = <K extends keyof DetailsForm>(key: K, next: DetailsForm[K]) => onChange({ ...value, [key]: next });
  const age = ageOn(value.birthDate);
  const text = (key: "fullName" | "address" | "emergencyName", maxLength: number, extra: { autoFocus?: boolean } = {}) => (
    <label className="field">
      <span className="field-label">{t(`userDetails.${key}`)}</span>
      <input className="input" type="text" autoComplete="off" maxLength={maxLength} value={value[key]} onChange={(event) => set(key, event.target.value)} disabled={disabled} {...extra} />
    </label>
  );
  const day = (key: "birthDate" | "hiredOn", max: string | undefined, hint: string) => {
    const error = errors[key];
    return (
      <div className="field">
        <label className="field-label" htmlFor={`${id}-${key}`}>{t(`userDetails.${key}`)}</label>
        <input id={`${id}-${key}`} className="input" type="date" autoComplete="off" min="1900-01-01" max={max} value={value[key]} onChange={(event) => set(key, event.target.value)} disabled={disabled}
          aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-${key}-note` : undefined} />
        {error ? <p id={`${id}-${key}-note`} className="field-error">{t(error)}</p> : hint && <p id={`${id}-${key}-note`} className="field-hint">{hint}</p>}
      </div>
    );
  };
  return (
    <div className="user-details-fields">
      {text("fullName", 120, { autoFocus })}
      <div className="user-details-pair">
        {day("birthDate", shopToday(), age === null ? "" : t("userDetails.age", { count: age }))}
        {day("hiredOn", undefined, "")}
      </div>
      {text("address", 200)}
      {text("emergencyName", 120)}
      <PhoneField id={`${id}-emergency`} label={t("userDetails.emergencyPhone")} value={value.emergencyPhone} disabled={disabled}
        error={errors.emergencyPhone && t(errors.emergencyPhone)} onChange={(next) => set("emergencyPhone", next)} />
      <label className="field">
        <span className="field-label">{t("userDetails.notes")}</span>
        <textarea className="input" rows={2} maxLength={500} value={value.notes} onChange={(event) => set("notes", event.target.value)} disabled={disabled} />
      </label>
    </div>
  );
}
