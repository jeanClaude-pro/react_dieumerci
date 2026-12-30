import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { PrintError, printErrorMessage } from "./printErrors";
import { sendReceiptPdf, type ReceiptPdf } from "./receiptPdf";

/** Prepares a receipt PDF and sends it. Failures are shown, never thrown. */
export function useReceiptPdf() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const send = useCallback(async (prepare: () => Promise<ReceiptPdf>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      if ((await sendReceiptPdf(await prepare())) === "downloaded") toast.success(t("receiptPdf.downloaded"));
    } catch (error) {
      toast.error(error instanceof PrintError ? printErrorMessage(error) : (error as Error)?.message || t("receiptPdf.failed"));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [t]);
  return { busy, send };
}
