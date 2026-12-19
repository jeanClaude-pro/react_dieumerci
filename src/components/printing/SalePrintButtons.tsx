import { Printer } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SaleDocumentSelection } from "../../printing/printPreferences";

const CHOICES = ["both", "receipt", "stub"] as const;

/** Receipt + stub, receipt only, or stub only. */
export default function SalePrintButtons({ disabled, onPrint }: {
  disabled: boolean;
  onPrint: (selection: SaleDocumentSelection) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={t("printing.documents.label")}>
      {CHOICES.map((choice) => (
        <button key={choice} type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => onPrint(choice)}>
          <Printer aria-hidden="true" />{t(`printing.documents.${choice}`)}
        </button>
      ))}
    </div>
  );
}
