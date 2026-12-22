import { useState } from "react";
import { Loader2, Phone, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import Dialog from "../components/ui/Dialog";
import { request } from "../lib/request";
import { DEFAULT_COUNTRY, splitPhone, toE164 } from "./countries";
import PhoneField from "./PhoneField";

/** An administrator adds, changes or removes the number an account signs in with. */
export default function PhoneDialog({ user, onClose, onSaved }: {
  user: { _id: string; username: string; phone?: string | null };
  onClose: () => void;
  onSaved: (phone: string | null) => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(() => (user.phone && splitPhone(user.phone)) || { iso: DEFAULT_COUNTRY, national: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (phone: string | null) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request("PUT", `/users/${user._id}/phone`, { phone: phone ?? "" });
      toast.success(t(phone ? "phone.saved" : "phone.removed", { name: user.username }));
      onSaved(phone);
    } catch (reason) {
      setError((reason as Error).message);
      setBusy(false);
    }
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const phone = toE164(value);
    if (phone) void save(phone);
    else setError(t("phone.invalid"));
  };
  return (
    <Dialog label={t("phone.dialogTitle", { name: user.username })} onClose={() => { if (!busy) onClose(); }}>
      <form className="dialog-panel closing-dialog" onSubmit={submit} aria-busy={busy} noValidate>
        <header className="dialog-head">
          <div><h2 className="dialog-title"><Phone aria-hidden="true" />{t("phone.label")}</h2><p className="dialog-subtitle">{user.username}</p></div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} disabled={busy} aria-label={t("common.close")}><X aria-hidden="true" /></button>
        </header>
        <div className="dialog-body">
          <PhoneField id="account-phone" label={t("phone.label")} value={value} onChange={(next) => { setValue(next); setError(""); }} error={error} hint={t("phone.adminHint")} disabled={busy} autoFocus required />
        </div>
        <footer className="dialog-foot">
          {user.phone && <button type="button" className="btn btn-danger-soft" onClick={() => void save(null)} disabled={busy}>{t("phone.remove")}</button>}
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden="true" />}{t("common.save")}</button>
        </footer>
      </form>
    </Dialog>
  );
}
