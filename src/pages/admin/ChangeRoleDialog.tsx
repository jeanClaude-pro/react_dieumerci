import { useState } from "react";
import { AlertTriangle, RefreshCw, UserCog, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import Dialog from "../../components/ui/Dialog";
import { roleLabel } from "../../i18n/nav";

/**
 * Gives a user another role. Chosen, then confirmed: the change signs the
 * person out and replaces the accesses granted one by one (the server does
 * both in the same write).
 */
export default function ChangeRoleDialog<R extends string>({ user, roles, hasCustomAccess, onClose, onConfirm }: {
  user: { username: string; role: R };
  roles: R[];
  hasCustomAccess: boolean;
  onClose: () => void;
  /** Resolves to an error message, or null once saved. */
  onConfirm: (role: R) => Promise<string | null>;
}) {
  const { t } = useTranslation();
  const [role, setRole] = useState<R>(user.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => { if (!busy) onClose(); };
  const save = async () => {
    if (busy || role === user.role) return;
    setBusy(true);
    setError("");
    const problem = await onConfirm(role);
    if (problem === null) return onClose();
    setError(problem);
    setBusy(false);
  };
  const title = t("admin.changeRole.title");
  return (
    <Dialog label={title} onClose={close}>
      <form className="dialog-panel closing-dialog" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <header className="dialog-head">
          <div><h2 className="dialog-title"><UserCog aria-hidden="true" />{title}</h2><p className="dialog-subtitle">{t("admin.changeRole.current", { name: user.username, role: roleLabel(t, user.role) })}</p></div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={close} disabled={busy} aria-label={t("common.close")}><X aria-hidden="true" /></button>
        </header>
        <div className="dialog-body grid gap-4">
          <fieldset className="choice-list">
            <legend className="sr-only">{t("admin.changeRole.new")}</legend>
            {roles.map((value) => (
              <label key={value} className={`choice-card ${role === value ? "is-checked" : ""}`}>
                <input type="radio" name="new-role" value={value} checked={role === value} onChange={() => setRole(value)} disabled={busy} />
                <span><strong>{roleLabel(t, value)}</strong><small>{t(`admin.changeRole.help.${value}`)}</small></span>
              </label>
            ))}
          </fieldset>
          {role !== user.role && <div className={`alert ${role === "admin" ? "alert-warning" : "alert-info"}`} role="status"><AlertTriangle aria-hidden="true" /><span>
            {role === "admin" && <><strong>{t("admin.changeRole.adminWarning")}</strong> </>}{t("admin.changeRole.signedOut", { name: user.username })}{hasCustomAccess && ` ${t("admin.changeRole.customLost")}`}</span></div>}
          {error && <div className="alert alert-danger" role="alert">{error}</div>}
        </div>
        <footer className="dialog-foot">
          <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>{t("common.cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={busy || role === user.role}>{busy && <RefreshCw className="animate-spin" aria-hidden="true" />}{t("admin.changeRole.confirm")}</button>
        </footer>
      </form>
    </Dialog>
  );
}
