import { useState, type ReactNode } from "react";
import { Check, Circle, Eye, EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { passwordStrength } from "./passwordRules";

/** A password box with its own show / hide button and its error. */
export function PasswordBox({ id, name, label, value, onChange, autoComplete, maxLength, error, alert, describedBy, disabled, autoFocus }: {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  maxLength: number;
  error?: string;
  /** The error is an answer of the server: announce it. */
  alert?: boolean;
  describedBy?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">{label}</label>
      <div className="relative">
        <input id={id} name={name} className="input pr-12" type={visible ? "text" : "password"} autoComplete={autoComplete}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={maxLength} required disabled={disabled} autoFocus={autoFocus}
          value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={error ? true : undefined}
          aria-describedby={[error ? `${id}-error` : "", describedBy].filter(Boolean).join(" ") || undefined} />
        <button type="button" className="absolute right-1 top-1/2 -translate-y-1/2 btn btn-ghost btn-icon text-gray-500" aria-pressed={visible}
          aria-label={`${visible ? t("login.hidePassword") : t("login.showPassword")} — ${label}`} onClick={() => setVisible((current) => !current)}>
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      </div>
      {error && <p id={`${id}-error`} className="field-error" role={alert ? "alert" : undefined}>{error}</p>}
    </div>
  );
}

/** Strength bar and live checklist of the password being chosen. */
export function PasswordGuide({ id, value, rules }: { id: string; value: string; rules: [boolean, ReactNode][] }) {
  const { t } = useTranslation();
  const strength = passwordStrength(value);
  return <>
    <div className="password-strength" id={`${id}-strength`} data-level={strength}>
      <span className="password-strength-bar" aria-hidden="true"><i /><i /><i /><i /></span>
      <span aria-live="polite">{t("account.password.strengthLabel")} <strong>{t(`account.password.strength.${strength}`)}</strong></span>
    </div>
    <ul className="password-rules" id={`${id}-rules`}>
      {rules.map(([done, label], index) => (
        <li key={index} className={done ? "is-done" : ""}>
          {done ? <Check aria-hidden="true" /> : <Circle aria-hidden="true" />}
          <span>{label}<span className="sr-only"> — {done ? t("account.password.ruleDone") : t("account.password.ruleTodo")}</span></span>
        </li>
      ))}
    </ul>
  </>;
}
