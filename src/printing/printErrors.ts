import { tr } from "../i18n/translate";

export type PrintErrorCode =
  | "qr-missing"
  | "qr-invalid"
  | "image-failed"
  | "not-ready"
  | "frame-failed"
  | "dialog-failed"
  | "empty";

/** A print document could not be prepared, or the print dialog could not be requested. */
export class PrintError extends Error {
  readonly code: PrintErrorCode;
  readonly cause?: unknown;

  constructor(code: PrintErrorCode, detail: string, cause?: unknown) {
    super(detail);
    this.name = "PrintError";
    this.code = code;
    this.cause = cause;
  }
}

/** Message for the cashier, in the interface language. */
export function printErrorMessage(error: unknown): string {
  if (!(error instanceof PrintError)) {
    return error instanceof Error && error.message
      ? error.message
      : tr("printing.error.generic", "Le document n'a pas pu être préparé pour l'impression.");
  }
  switch (error.code) {
    case "qr-missing":
    case "qr-invalid":
      return tr("printing.error.qr", "Le QR de contrôle est absent ou invalide : rien n'a été envoyé à l'impression.");
    case "image-failed":
      return tr("printing.error.image", "Une image du document n'a pas pu être chargée : rien n'a été envoyé à l'impression.");
    case "not-ready":
      return tr("printing.error.timeout", "La préparation du document a pris trop de temps. Réessayez.");
    case "dialog-failed":
      return tr("printing.error.dialog", "Le navigateur n'a pas pu ouvrir la fenêtre d'impression. Réessayez.");
    default:
      return tr("printing.error.generic", "Le document n'a pas pu être préparé pour l'impression.");
  }
}
