import { useEffect, useId, useRef, useState } from "react";
import { Check, Circle, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../hooks/useAuth";
import { ApiError, request } from "../lib/request";
import { checkPassword, PASSWORD_MAX, passwordStrength } from "./passwordRules";

type Field = "currentPassword" | "newPassword" | "confirmPassword";
const EMPTY: Record<Field, string> = { currentPassword: "", newPassword: "", confirmPassword: "" };

// Which box a refusal concerns, so the message is announced with it.
const FIELD_OF: Record<string, Field> = {
  WRONG_CURRENT_PASSWORD: "currentPassword",
  PASSWORD_MISMATCH: "confirmPassword",
  PASSWORD_UNCHANGED: "newPassword",
  PASSWORD_TOO_SHORT: "newPassword",
  PASSWORD_TOO_LONG: "newPassword",
  PASSWORD_TOO_COMMON: "newPassword",
  PASSWORD_CONTAINS_IDENTIFIER: "newPassword",
};

/** Changes the signed-in user's own password. Values live in this form only. */
export default function PasswordForm() {
  const { t } = useTranslation();
  const { user, clearAuth } = useAuth();
  const id = useId();
  const [values, setValues] = useState(EMPTY);
  const [visible, setVisible] = useState<Record<Field, boolean>>({ currentPassword: false, newPassword: false, confirmPassword: false });
  const [error, setError] = useState<{ field: Field | null; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const checks = checkPassword(values.newPassword, values.confirmPassword, values.currentPassword, user);
  const strength = passwordStrength(values.newPassword);
  const ready = values.currentPassword !== "" && Object.values(checks).every(Boolean);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await request("POST", "/auth/change-password", values);
      setValues(EMPTY);
      // Every session was ended by the server, this one included.
      clearAuth();
      window.location.assign("/login?reason=password-changed");
    } catch (reason) {
      const problem = reason instanceof ApiError ? reason : new ApiError(0, "", t("account.password.failed"));
      const field = FIELD_OF[problem.code] ?? null;
      const message = problem.code === "NETWORK" ? t("account.password.network") : problem.message;
      setError({ field, message });
      if (field === "currentPassword") setValues((current) => ({ ...current, currentPassword: "" }));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  // Once the boxes are enabled again: straight to the one to correct.
  useEffect(() => {
    if (!busy && error?.field) document.getElementById(`${id}-${error.field}`)?.focus();
  }, [busy, error, id]);

  const input = (field: Field, label: string, autoComplete: string, describedBy = "") => {
    const failed = error?.field === field;
    const mismatch = field === "confirmPassword" && values.confirmPassword !== "" && !checks.matches;
    return (
      <div className="field">
        <label htmlFor={`${id}-${field}`} className="field-label">{label}</label>
        <div className="relative">
          <input id={`${id}-${field}`} name={field} className="input pr-12" type={visible[field] ? "text" : "password"} autoComplete={autoComplete}
            autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={field === "currentPassword" ? 1024 : PASSWORD_MAX} required disabled={busy}
            value={values[field]} onChange={(event) => { setValues((current) => ({ ...current, [field]: event.target.value })); if (failed) setError(null); }}
            aria-invalid={failed || mismatch || undefined}
            aria-describedby={[failed || mismatch ? `${id}-${field}-error` : "", describedBy].filter(Boolean).join(" ") || undefined} />
          <button type="button" className="absolute right-1 top-1/2 -translate-y-1/2 btn btn-ghost btn-icon text-gray-500" aria-pressed={visible[field]}
            aria-label={`${visible[field] ? t("login.hidePassword") : t("login.showPassword")} — ${label}`}
            onClick={() => setVisible((current) => ({ ...current, [field]: !current[field] }))}>
            {visible[field] ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          </button>
        </div>
        {(failed || mismatch) && <p id={`${id}-${field}-error`} className="field-error" role={failed ? "alert" : undefined}>{failed ? error?.message : t("account.password.mismatch")}</p>}
      </div>
    );
  };

  const rules: [boolean, string][] = [
    [checks.length, t("account.password.ruleLength")],
    [checks.notIdentifier, t("account.password.ruleIdentifier")],
    [checks.different, t("account.password.ruleDifferent")],
    [checks.matches, t("account.password.ruleMatch")],
  ];

  return (
    <form className="password-form" onSubmit={submit} aria-busy={busy}>
      {/* Lets password managers attach the new password to the right account. */}
      <input type="text" name="username" autoComplete="username" value={user?.email ?? ""} readOnly hidden />
      {input("currentPassword", t("account.password.current"), "current-password")}
      {input("newPassword", t("account.password.new"), "new-password", `${id}-rules ${id}-strength`)}
      <div className="password-strength" id={`${id}-strength`} data-level={strength}>
        <span className="password-strength-bar" aria-hidden="true"><i /><i /><i /><i /></span>
        <span aria-live="polite">{t("account.password.strengthLabel")} <strong>{t(`account.password.strength.${strength}`)}</strong></span>
      </div>
      <ul className="password-rules" id={`${id}-rules`}>
        {rules.map(([done, label]) => (
          <li key={label} className={done ? "is-done" : ""}>
            {done ? <Check aria-hidden="true" /> : <Circle aria-hidden="true" />}
            <span>{label}<span className="sr-only"> — {done ? t("account.password.ruleDone") : t("account.password.ruleTodo")}</span></span>
          </li>
        ))}
      </ul>
      <p className="field-hint">{t("account.password.tip")}</p>
      {input("confirmPassword", t("account.password.confirm"), "new-password")}
      {error && !error.field && <div className="alert alert-danger" role="alert">{error.message}</div>}
      <p className="field-hint">{t("account.password.logoutNotice")}</p>
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!ready || busy}>
        {busy ? <><Loader2 className="animate-spin" aria-hidden="true" />{t("common.saving")}</> : <><KeyRound aria-hidden="true" />{t("account.password.submit")}</>}
      </button>
    </form>
  );
}
