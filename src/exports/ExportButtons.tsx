import { useRef, useState } from "react";
import { FileDown, Loader2, Printer } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { loadShop } from "../printing/shop";
import { PrintError, printErrorMessage } from "../printing/printErrors";
import { printDocument } from "../printing/printService";
import { buildTableDocument, sendTableReport, type TableReport } from "./tableReport";

/**
 * "PDF" and "Imprimer" of a module. `prepare` reads every record of the chosen
 * period from the server, only when one of them is pressed.
 */
export default function ExportButtons({ prepare, disabled = false }: { prepare: () => Promise<TableReport> | TableReport; disabled?: boolean }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<"pdf" | "print" | null>(null);
  const running = useRef(false);
  const run = async (kind: "pdf" | "print") => {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    try {
      const [report, shop] = await Promise.all([prepare(), loadShop()]);
      if (kind === "print") await printDocument(buildTableDocument(t, shop, report), { key: `list:${report.name}` });
      else if ((await sendTableReport(t, shop, report)) === "downloaded") toast.success(t("receiptPdf.downloaded"));
    } catch (error) {
      toast.error(error instanceof PrintError ? printErrorMessage(error) : (error as Error)?.message || t("receiptPdf.failed"));
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  return (
    <div className="export-buttons" role="group" aria-label={t("exports.label")}>
      <button type="button" className="btn btn-secondary" disabled={disabled || busy !== null} onClick={() => void run("pdf")} aria-label={t("exports.pdf")} title={t("exports.pdf")}>
        {busy === "pdf" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <FileDown aria-hidden="true" />}<span>PDF</span>
      </button>
      <button type="button" className="btn btn-secondary" disabled={disabled || busy !== null} onClick={() => void run("print")} aria-label={t("exports.print")} title={t("exports.print")}>
        {busy === "print" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Printer aria-hidden="true" />}<span>{t("common.print")}</span>
      </button>
    </div>
  );
}
