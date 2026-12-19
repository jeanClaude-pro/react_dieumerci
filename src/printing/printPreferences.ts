/**
 * Thermal print preferences of this device (each till has its own printer),
 * kept in localStorage. They only cover what a web page controls: layout and
 * document choice. Printer selection, paper cut and print density belong to
 * the operating system's printer driver.
 */
export type PaperWidth = 80 | 58;
/** driver: the page is the paper format set in the driver. fit: one page per document, at its real height. */
export type PageLength = "driver" | "fit";
/** page: one print job, one page per document. jobs: one print dialog per document, in order. */
export type DocumentSeparation = "page" | "jobs";
export type SaleDocumentSelection = "both" | "receipt" | "stub";

export interface PrintPreferences {
  paperWidth: PaperWidth;
  /** Width the print head really covers: 72 mm on 80 mm Epson TM-T20 printers. */
  printableWidth: number;
  margin: number;
  qrSize: number;
  pageLength: PageLength;
  separation: DocumentSeparation;
  saleDocuments: SaleDocumentSelection;
}

export const PRINT_PREFERENCES_KEY = "print.preferences";

export const DEFAULT_PRINT_PREFERENCES: PrintPreferences = {
  paperWidth: 80,
  printableWidth: 72,
  margin: 1,
  qrSize: 42,
  pageLength: "driver",
  separation: "page",
  saleDocuments: "both",
};

export const PRINT_LIMITS = {
  80: { printableWidth: { min: 60, max: 76, default: 72 }, qrSize: { min: 30, max: 50 } },
  58: { printableWidth: { min: 40, max: 54, default: 48 }, qrSize: { min: 30, max: 46 } },
  margin: { min: 0, max: 4 },
} as const;

function bounded(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" || (typeof value === "string" && value !== "") ? Number(value) : NaN;
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

/** Turns any stored or typed value into usable preferences. */
export function normalizePrintPreferences(input: unknown): PrintPreferences {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<Record<keyof PrintPreferences, unknown>>;
  const paperWidth: PaperWidth = Number(raw.paperWidth) === 58 ? 58 : 80;
  const limits = PRINT_LIMITS[paperWidth];
  const printableWidth = bounded(raw.printableWidth, limits.printableWidth.min, limits.printableWidth.max, limits.printableWidth.default);
  const margin = bounded(raw.margin, PRINT_LIMITS.margin.min, PRINT_LIMITS.margin.max, DEFAULT_PRINT_PREFERENCES.margin);
  const qrRoom = printableWidth - margin * 2;
  const qrSize = Math.min(qrRoom, bounded(raw.qrSize, limits.qrSize.min, limits.qrSize.max, Math.min(DEFAULT_PRINT_PREFERENCES.qrSize, limits.qrSize.max)));
  return {
    paperWidth,
    printableWidth,
    margin,
    qrSize,
    pageLength: raw.pageLength === "fit" ? "fit" : "driver",
    separation: raw.separation === "jobs" ? "jobs" : "page",
    saleDocuments: raw.saleDocuments === "receipt" || raw.saleDocuments === "stub" ? raw.saleDocuments : "both",
  };
}

export function loadPrintPreferences(): PrintPreferences {
  try {
    return normalizePrintPreferences(JSON.parse(localStorage.getItem(PRINT_PREFERENCES_KEY) || "null"));
  } catch {
    return { ...DEFAULT_PRINT_PREFERENCES };
  }
}

/** Returns false when the browser refuses storage (private mode, full disk). */
export function savePrintPreferences(preferences: PrintPreferences): boolean {
  try {
    localStorage.setItem(PRINT_PREFERENCES_KEY, JSON.stringify(normalizePrintPreferences(preferences)));
    return true;
  } catch {
    return false;
  }
}
