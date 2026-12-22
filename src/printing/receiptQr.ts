import QRCode from "qrcode";
import { PrintError } from "./printErrors";

/** Opaque token issued by the server (jean-server/utils/receiptTokenCrypto.js). */
const RECEIPT_TOKEN = /^EDM1:[A-Za-z0-9_-]{43}$/;
/** Code of an expense receipt (jean-server/utils/expenseReceipts.js): 20 characters, the smallest QR. */
const EXPENSE_CODE = /^DEP:[0-9A-HJKMNP-TV-Z]{16}$/;
/** 203 dpi: print-head resolution of the Epson TM-T20 family. */
const DOTS_PER_MM = 203 / 25.4;
/** Blank border required around a QR code, in modules. */
const QUIET_ZONE = 4;
const PIXELS_PER_MODULE = 8;

export interface QrImage {
  dataUrl: string;
  /** Modules per side, quiet zone included. */
  modules: number;
}

/** Renders a QR locally (no network), with a whole number of pixels per module. */
export async function renderQr(text: string): Promise<QrImage> {
  try {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
    const dataUrl = await QRCode.toDataURL(text, {
      errorCorrectionLevel: "M",
      margin: QUIET_ZONE,
      scale: PIXELS_PER_MODULE,
      color: { dark: "#000000", light: "#ffffff" },
    });
    return { dataUrl, modules: modules.size + QUIET_ZONE * 2 };
  } catch (error) {
    throw new PrintError("qr-invalid", "The QR code could not be generated.", error);
  }
}

/** QR of a receipt. The token is never generated or altered here, and never logged. */
export async function createReceiptQr(token: string | null | undefined): Promise<QrImage> {
  if (!token) throw new PrintError("qr-missing", "The sale has no receipt token.");
  if (!RECEIPT_TOKEN.test(token)) throw new PrintError("qr-invalid", "The receipt token is malformed.");
  return renderQr(token);
}

/** QR of a validated expense, never interchangeable with a sale's. */
export async function createExpenseQr(code: string | null | undefined): Promise<QrImage> {
  if (!code) throw new PrintError("qr-missing", "The expense has no receipt code.");
  if (!EXPENSE_CODE.test(code)) throw new PrintError("qr-invalid", "The expense code is malformed.");
  return renderQr(code);
}

/**
 * Printed size closest to the preferred one for which every module covers a
 * whole number of printer dots: modules stay equal, edges stay sharp.
 */
export function qrPrintSizeMm(modules: number, preferredMm: number): number {
  const dots = Math.max(3, Math.floor((preferredMm * DOTS_PER_MM) / modules));
  return (modules * dots) / DOTS_PER_MM;
}
