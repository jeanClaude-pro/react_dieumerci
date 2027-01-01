import QRCode from "qrcode";
import { escapeHtml } from "./html";
import { PrintError } from "./printErrors";

/** Opaque token issued by the server (jean-server/utils/receiptTokenCrypto.js). */
const RECEIPT_TOKEN = /^EDM1:[A-Za-z0-9_-]{43}$/;
/** Code of an expense receipt (jean-server/utils/expenseReceipts.js): 20 characters. */
const EXPENSE_CODE = /^DEP:[0-9A-HJKMNP-TV-Z]{16}$/;
/** Code of an entry, on both of its papers (jean-server/utils/entryReceipts.js). */
const ENTRY_CODE = /^ENT:[0-9A-HJKMNP-TV-Z]{16}$/;
/** Code of a transfer slip (jean-server/utils/stockTransfers.js). */
const TRANSFER_CODE = /^TRF:[0-9A-HJKMNP-TV-Z]{16}$/;
/**
 * Every code uses the same QR format (33 modules, 41 with the blank border), so
 * all of them print at the same size with modules of the same width.
 */
const QR_VERSION = 4;
/** 203 dpi: print-head resolution of the Epson TM-T20 family. */
const DOTS_PER_MM = 203 / 25.4;
/** Blank border required around a QR code, in modules. */
const QUIET_ZONE = 4;
const PIXELS_PER_MODULE = 8;
/** Whole printer dots per module: modules stay equal, edges stay sharp. */
const DOTS_PER_MODULE = 6;
const QR_MODULES = 17 + 4 * QR_VERSION + QUIET_ZONE * 2;

/** The size of every QR code of the application: 30.8 mm, blank border included. */
export const QR_SIZE_MM = (QR_MODULES * DOTS_PER_MODULE) / DOTS_PER_MM;

export interface QrImage {
  dataUrl: string;
  /** Modules per side, quiet zone included. */
  modules: number;
}

/** Renders a QR locally (no network), with a whole number of pixels per module. */
export async function renderQr(text: string, errorCorrectionLevel: "M" | "H" = "M"): Promise<QrImage> {
  try {
    const { modules } = QRCode.create(text, { version: QR_VERSION, errorCorrectionLevel });
    const dataUrl = await QRCode.toDataURL(text, {
      version: QR_VERSION,
      errorCorrectionLevel,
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
  // Shorter than a sale's: the room left makes it readable even when damaged.
  return renderQr(code, "H");
}

/** QR of an entry: the cashier supervisor scans it when the money is in the caisse. */
export async function createEntryQr(code: string | null | undefined): Promise<QrImage> {
  if (!code) throw new PrintError("qr-missing", "The entry has no code.");
  if (!ENTRY_CODE.test(code)) throw new PrintError("qr-invalid", "The entry code is malformed.");
  return renderQr(code, "H");
}

/** QR of a transfer slip: read in "Contrôle sortie" only. */
export async function createTransferQr(code: string | null | undefined): Promise<QrImage> {
  if (!code) throw new PrintError("qr-missing", "The transfer has no code.");
  if (!TRANSFER_CODE.test(code)) throw new PrintError("qr-invalid", "The transfer code is malformed.");
  return renderQr(code, "H");
}

/**
 * QR that names a receipt by its number (jean-server/utils/receiptLookup.js):
 * an administrator finds it again with it, and it gives no other right.
 */
export async function createReferenceQr(number: string): Promise<QrImage> {
  if (!/^[A-Za-z0-9_-]{4,58}$/.test(number)) throw new PrintError("qr-invalid", "The receipt number is malformed.");
  return renderQr(`REF:${number}`);
}

/** The printed image of a QR code, the same size on every document. */
export function qrImageHtml(qr: QrImage, alt: string): string {
  const size = `${QR_SIZE_MM.toFixed(3)}mm`;
  return `<img src="${escapeHtml(qr.dataUrl)}" style="width:${size};height:${size}" alt="${escapeHtml(alt)}">`;
}
