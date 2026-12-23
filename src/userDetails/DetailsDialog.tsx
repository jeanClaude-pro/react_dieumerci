import { useState } from "react";
import { IdCard, Loader2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import Dialog from "../components/ui/Dialog";
import { request } from "../lib/request";
import DetailsFields from "./DetailsFields";
import { emptyDetails, readDetails, type DetailsErrors, type UserDetails } from "./details";

/** An administrator records what the user gave: date of birth, address, person to call… */
export default function DetailsDialog({ user, onClose, onSaved }: {
  user: { _id: string; username: string; details?: UserDetails | null };
  onClose: () => void;
  onSaved: (details: UserDetails | null) => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState(() => emptyDetails(user.details));
  const [errors, setErrors] = useState<DetailsErrors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const read = readDetails(form);
    setErrors(read.errors ?? {});
    if (!read.details) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await request<{ details?: UserDetails }>("PUT", `/users/${user._id}/details`, read.details);
      toast.success(t("userDetails.saved", { name: user.username }));
      onSaved(data.details ?? null);
    } catch (reason) {
      setError((reason as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog label={t("userDetails.dialogTitle", { name: user.username })} onClose={() => { if (!busy) onClose(); }}>
      <form className="dialog-panel closing-dialog" onSubmit={(event) => void submit(event)} aria-busy={busy} noValidate>
        <header className="dialog-head">
          <div><h2 className="dialog-title"><IdCard aria-hidden="true" />{t("userDetails.title")}</h2><p className="dialog-subtitle">{user.username}</p></div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} disabled={busy} aria-label={t("common.close")}><X aria-hidden="true" /></button>
        </header>
        <div className="dialog-body">
          <p className="field-hint mb-4">{t("userDetails.privacy")}</p>
          <DetailsFields id="account-details" value={form} errors={errors} disabled={busy} autoFocus onChange={(next) => { setForm(next); setErrors({}); setError(""); }} />
          {error && <div className="alert alert-danger mt-4" role="alert">{error}</div>}
        </div>
        <footer className="dialog-foot">
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden="true" />}{t("common.save")}</button>
        </footer>
      </form>
    </Dialog>
  );
}
