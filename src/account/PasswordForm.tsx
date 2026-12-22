import { useEffect, useId, useRef, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../hooks/useAuth";
import { ApiError, request } from "../lib/request";
import { PasswordBox, PasswordGuide } from "./PasswordParts";
import { checkPassword, PASSWORD_MAX } from "./passwordRules";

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

/** Changes the signed-in administrator's own password. Values live in this form only. */
export default function PasswordForm() {
  const { t } = useTranslation();
  const { user, clearAuth } = useAuth();
  const id = useId();
  const [values, setValues] = useState(EMPTY);
  const [error, setError] = useState<{ field: Field | null; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const checks = checkPassword(values.newPassword, values.confirmPassword, values.currentPassword, user);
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
    return <PasswordBox id={`${id}-${field}`} name={field} label={label} value={values[field]} autoComplete={autoComplete} describedBy={describedBy} disabled={busy}
      maxLength={field === "currentPassword" ? 1024 : PASSWORD_MAX} error={failed ? error?.message : mismatch ? t("account.password.mismatch") : undefined} alert={failed}
      onChange={(value) => { setValues((current) => ({ ...current, [field]: value })); if (failed) setError(null); }} />;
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
      <PasswordGuide id={id} value={values.newPassword} rules={rules} />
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
