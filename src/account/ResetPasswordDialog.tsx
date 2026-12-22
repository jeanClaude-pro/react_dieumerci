import { useEffect, useId, useRef, useState } from "react";
import { KeyRound, Loader2, LogOut, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import Dialog from "../components/ui/Dialog";
import { ApiError, request } from "../lib/request";
import { PasswordBox, PasswordGuide } from "./PasswordParts";
import { checkPassword, PASSWORD_MAX } from "./passwordRules";

type Field = "newPassword" | "confirmPassword" | "adminPassword";
const EMPTY: Record<Field, string> = { newPassword: "", confirmPassword: "", adminPassword: "" };
const FIELD_OF: Record<string, Field> = {
  WRONG_ADMIN_PASSWORD: "adminPassword",
  PASSWORD_MISMATCH: "confirmPassword",
  PASSWORD_TOO_SHORT: "newPassword",
  PASSWORD_TOO_LONG: "newPassword",
  PASSWORD_TOO_COMMON: "newPassword",
  PASSWORD_CONTAINS_IDENTIFIER: "newPassword",
};

/** An administrator gives a user a new password. Values live in this dialog only. */
export default function ResetPasswordDialog({ user, onClose }: {
  user: { _id: string; username: string; email: string; phone?: string | null };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [values, setValues] = useState(EMPTY);
  const [error, setError] = useState<{ field: Field | null; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const checks = checkPassword(values.newPassword, values.confirmPassword, "", user);
  const ready = values.adminPassword !== "" && checks.length && checks.notIdentifier && checks.matches;
  const close = () => { if (!busy) onClose(); };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await request("PUT", `/users/${user._id}/password`, values);
      toast.success(t("admin.reset.done", { name: user.username }), { autoClose: 8000 });
      onClose();
    } catch (reason) {
      const problem = reason as ApiError;
      const field = FIELD_OF[problem.code] ?? null;
      setError({ field, message: problem.code === "NETWORK" ? t("admin.reset.network") : problem.message });
      if (field === "adminPassword") setValues((current) => ({ ...current, adminPassword: "" }));
      setBusy(false);
    } finally {
      sending.current = false;
    }
  };
  useEffect(() => {
    if (!busy && error?.field) document.getElementById(`${id}-${error.field}`)?.focus();
  }, [busy, error, id]);

  const box = (field: Field, label: string, extra: { describedBy?: string; autoFocus?: boolean } = {}) => {
    const failed = error?.field === field;
    const mismatch = field === "confirmPassword" && values.confirmPassword !== "" && !checks.matches;
    return <PasswordBox id={`${id}-${field}`} name={field} label={label} value={values[field]} disabled={busy} {...extra}
      autoComplete={field === "adminPassword" ? "current-password" : "new-password"} maxLength={field === "adminPassword" ? 1024 : PASSWORD_MAX}
      error={failed ? error?.message : mismatch ? t("account.password.mismatch") : undefined} alert={failed}
      onChange={(value) => { setValues((current) => ({ ...current, [field]: value })); if (failed) setError(null); }} />;
  };
  return (
    <Dialog label={t("admin.reset.dialog", { name: user.username })} onClose={close}>
      <form className="dialog-panel closing-dialog" onSubmit={submit} aria-busy={busy} autoComplete="off">
        <header className="dialog-head">
          <div><h2 className="dialog-title"><KeyRound aria-hidden="true" />{t("admin.reset.title")}</h2><p className="dialog-subtitle break-all">{user.username} · {user.email}</p></div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={close} disabled={busy} aria-label={t("common.close")}><X aria-hidden="true" /></button>
        </header>
        <div className="dialog-body password-form">
          {box("newPassword", t("account.password.new"), { describedBy: `${id}-rules ${id}-strength`, autoFocus: true })}
          <PasswordGuide id={id} value={values.newPassword} rules={[
            [checks.length, t("account.password.ruleLength")],
            [checks.notIdentifier, t("admin.reset.ruleIdentifier")],
            [checks.matches, t("account.password.ruleMatch")],
          ]} />
          {box("confirmPassword", t("account.password.confirm"))}
          <div className="reset-confirm">{box("adminPassword", t("admin.reset.adminPassword"), { describedBy: `${id}-why` })}
            <p id={`${id}-why`} className="field-hint">{t("admin.reset.why")}</p></div>
          <p className="alert alert-info"><LogOut aria-hidden="true" /><span>{t("admin.reset.notice", { name: user.username })}</span></p>
          {error && !error.field && <div className="alert alert-danger" role="alert">{error.message}</div>}
        </div>
        <footer className="dialog-foot">
          <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>{t("common.cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={!ready || busy}>{busy && <Loader2 className="animate-spin" aria-hidden="true" />}{t("admin.reset.submit")}</button>
        </footer>
      </form>
    </Dialog>
  );
}
