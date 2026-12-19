import { AlertTriangle, Info, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PrintJobState } from "../../printing/usePrintJob";

/** What the browser is doing with the current print request; never claims that paper came out. */
export default function PrintStatus({ state }: { state: PrintJobState }) {
  const { t } = useTranslation();
  if (state.phase === "idle") return null;
  if (state.phase === "failed") {
    return <div className="alert alert-danger" role="alert"><AlertTriangle aria-hidden="true" /><span>{state.error}</span></div>;
  }
  const text = {
    preparing: t("printing.status.preparing"),
    dialog: t("printing.status.dialog"),
    closed: t("printing.status.closed"),
    unconfirmed: t("printing.status.unconfirmed"),
  }[state.phase];
  return (
    <div className="alert alert-info" role="status">
      {state.phase === "preparing" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Info aria-hidden="true" />}
      <span>{text}</span>
    </div>
  );
}
