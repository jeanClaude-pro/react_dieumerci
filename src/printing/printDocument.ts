import { activeLocale } from "../i18n/translate";
import { FESTIVE_GREETING_CSS } from "../utils/festiveGreeting";
import { escapeHtml } from "./html";
import type { PrintPreferences } from "./printPreferences";

/** One physical document (customer receipt, stub, report…). */
export interface PrintSection {
  /** Unique within the print document; lowercase letters and dashes. */
  id: string;
  /** Markup whose dynamic values are already escaped (see html.ts). */
  html: string;
  /** The section must not be printed without a valid control QR. */
  requiresQr?: boolean;
}

export interface PrintDocument {
  title: string;
  /** thermal: receipt roll. a4: reports and inventory documents. */
  format: "thermal" | "a4";
  /** Printed in this order, each on its own page. */
  sections: PrintSection[];
}

export const QR_IMAGE_SELECTOR = ".receipt-qr img";

const COMMON_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { background: #fff; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .print-section { break-inside: auto; }
  .print-section + .print-section { break-before: page; page-break-before: always; }
`;

// Black on white only: light grey fills become scattered dots on thermal paper.
const THERMAL_CSS = `
  body { font-family: 'Courier New', Courier, monospace; font-size: 12px; font-weight: bold; line-height: 1.2; }
  .thermal { position: relative; margin: 0 auto; text-align: center; overflow-wrap: anywhere; }
  .logo-watermark { position: absolute; top: 50%; left: 50%; width: 65%; transform: translate(-50%, -50%); opacity: 0.18; z-index: 0; }
  .content-wrapper { position: relative; z-index: 1; }
  .notice { border: 2px solid #000; padding: 1mm; margin-bottom: 2mm; font-size: 12px; }
  .header { margin-bottom: 2mm; padding-bottom: 1mm; border-bottom: 3px double #000; }
  .shop-name { font-size: 14px; margin-bottom: 0.5mm; text-transform: uppercase; }
  .shop-details { font-size: 10px; margin-bottom: 0.3mm; }
  .receipt-info { margin: 2mm 0; padding: 1mm 2mm; border-left: 3px solid #000; text-align: left; }
  .box { margin: 2mm 0; padding: 1mm 2mm; border: 1px solid #000; border-radius: 3px; text-align: left; font-size: 10px; break-inside: avoid; }
  .box > div + div { margin-top: 0.3mm; }
  .box.is-centered { text-align: center; }
  .title-bar { font-size: 11px; margin: 1mm 0; padding: 1mm 2mm; text-transform: uppercase; background: #000; color: #fff; border-radius: 2px; break-after: avoid; }
  .title-bar.is-strong { font-size: 13px; padding: 2mm; }
  .items-col-header { display: flex; justify-content: space-between; padding: 1mm 2mm; text-transform: uppercase; font-size: 10px; border-bottom: 1px solid #000; break-after: avoid; }
  .item-row { display: flex; flex-wrap: wrap; justify-content: space-between; margin-bottom: 0.5mm; padding: 0.5mm 2mm; border-bottom: 1px dotted #000; font-size: 10px; break-inside: avoid; }
  .item-name { flex: 1; min-width: 0; text-align: left; padding-right: 1mm; }
  .item-quantity { width: 10mm; text-align: center; }
  .item-amount { width: 100%; text-align: left; padding-left: 2mm; }
  .detail-row { display: flex; justify-content: space-between; gap: 2mm; margin-bottom: 0.5mm; padding: 0.5mm 2mm; border-bottom: 1px dotted #000; font-size: 10px; break-inside: avoid; }
  .detail-row > :first-child { text-align: left; overflow-wrap: break-word; }
  .detail-row > :last-child { text-align: right; min-width: 0; }
  .total-section { margin-top: 2mm; padding: 1mm 2mm; border: 1px solid #000; border-radius: 3px; break-inside: avoid; }
  .total-row { display: flex; justify-content: space-between; gap: 2mm; margin-bottom: 0.5mm; font-size: 11px; }
  .total-row > :first-child { text-align: left; overflow-wrap: break-word; }
  .total-row > :last-child { text-align: right; min-width: 0; }
  .receipt-qr { margin: 0.5mm auto 1mm; background: #fff; break-inside: avoid; }
  .receipt-qr img { display: block; margin: 0 auto; image-rendering: pixelated; }
  .qr-promo { margin-top: 0.5mm; font-size: 9px; line-height: 1.15; }
  .footer { margin-top: 2mm; padding: 1mm 2mm; border-top: 1px dashed #000; font-size: 10px; break-inside: avoid; }
  .footer.is-boxed { border: 1px solid #000; border-radius: 3px; }
  .footer > div { margin: 0.4mm 0; }
  .footer .small { font-size: 9px; }
  /* Whose paper it is: a plain line for the client, a framed band for the cash desk. */
  .copy-name { margin: 1mm 0; font-size: 11px; text-transform: uppercase; }
  .cashier-band { margin-bottom: 1.5mm; padding: 1.5mm; border: 3px solid #000; font-size: 12px; text-transform: uppercase; }
  .cashier-copy { margin: -1.5mm -1.5mm 1mm; padding: 1mm; background: #000; color: #fff; font-size: 14px; }
  .cashier-amount { margin-top: 0.5mm; font-size: 20px; }
  .signatures { display: flex; gap: 4mm; margin: 9mm 1mm 1mm; font-size: 10px; break-inside: avoid; }
  .signatures > div { flex: 1; padding-top: 0.7mm; border-top: 1px solid #000; }
  .cut-line { margin-top: 2mm; font-size: 10px; letter-spacing: 1px; white-space: nowrap; overflow: hidden; }

  /* Larger type of the cash-in / cash-out receipts. */
  .is-large .shop-name { font-size: 15px; }
  .is-large .shop-details { font-size: 11px; line-height: 1.1; }
  .is-large .receipt-info { margin: 1mm 0; padding: 1mm; text-align: center; }
  .is-large .box { margin: 1mm 0; padding: 1mm; font-size: 12px; }
  .is-large .title-bar { font-size: 13px; padding: 1mm; }
  .is-large .title-bar.is-strong { font-size: 14px; padding: 2mm; }
  .is-large .detail-row { font-size: 12px; padding: 0 1mm; }
  .is-large .total-section { margin-top: 1mm; padding: 1mm; }
  .is-large .total-row { font-size: 13px; }
  .is-large .footer { margin-top: 1mm; padding: 1mm; font-size: 12px; }
  .is-large .footer .small { font-size: 10px; }
  ${FESTIVE_GREETING_CSS}
`;

const A4_CSS = `
  body { font-family: 'Inter Variable', Inter, system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 10.5pt; line-height: 1.45; }
  h1 { font-size: 16pt; margin-bottom: 3mm; }
  h2 { font-size: 12.5pt; margin: 6mm 0 2mm; break-after: avoid; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th, td { padding: 1.5mm 2mm; border-bottom: 0.3mm solid #999; text-align: left; vertical-align: top; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }

  /* Lists of the modules: 50 records on each sheet, one line each. */
  .list-sheet { font-size: 7.5pt; line-height: 1.2; }
  .list-sheet header { display: flex; justify-content: space-between; gap: 6mm; margin-bottom: 2mm; padding-bottom: 1.5mm; border-bottom: 0.5mm solid #24613f; }
  .list-sheet header > div { display: grid; }
  .list-sheet header > div + div { text-align: right; }
  .list-sheet header strong { font-size: 11pt; }
  .list-sheet table { table-layout: fixed; }
  .list-sheet th, .list-sheet td { height: 4.65mm; padding: 0 1mm; overflow: hidden; border-bottom: 0.1mm solid #bbb; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; }
  .list-sheet th { border-bottom: 0.4mm solid #000; }
  .list-sheet .num { text-align: right; }
  .list-totals { display: grid; gap: 0.6mm; width: 90mm; margin: 2mm 0 0 auto; font-size: 8.5pt; break-inside: avoid; }
  .list-totals div { display: flex; justify-content: space-between; }
  .list-totals dd { font-weight: 700; }
`;

function formatCss(document: PrintDocument, preferences: PrintPreferences): string {
  if (document.format === "a4") return `@page { size: A4; margin: 14mm; }${A4_CSS}`;
  // No page size here: "80mm auto" is not valid CSS, and a roll has no fixed
  // length. The driver's paper format applies, or the measured height when
  // the "fit" preference is on (see fitPagesToContent).
  return `@page { margin: 0; }${THERMAL_CSS}
  .print-section { width: 100%; max-width: ${preferences.paperWidth}mm; }
  .thermal { width: 100%; max-width: ${preferences.printableWidth}mm; padding: 1mm ${preferences.margin}mm; }`;
}

/** Complete, self-contained HTML of a print document. */
export function renderPrintHtml(document: PrintDocument, preferences: PrintPreferences): string {
  const sections = document.sections
    .map((section) => {
      const body = document.format === "thermal" ? section.html : `<main>${section.html}</main>`;
      return `<section class="print-section" data-print-section="${escapeHtml(section.id)}"${section.requiresQr ? " data-requires-qr" : ""}>${body}</section>`;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="${escapeHtml(activeLocale().slice(0, 2))}">
  <head>
    <meta charset="utf-8">
    <title>${escapeHtml(document.title)}</title>
    <style>${COMMON_CSS}${formatCss(document, preferences)}</style>
  </head>
  <body>
${sections}
  </body>
</html>`;
}

/**
 * "fit" preference: gives every thermal section a page of exactly its own
 * height, so that long receipts stay on one page and short ones waste no roll.
 * Must run once images and fonts are ready.
 */
export function fitPagesToContent(target: Document, preferences: PrintPreferences): void {
  const MM_PER_PX = 25.4 / 96;
  const rules = Array.from(target.querySelectorAll<HTMLElement>("[data-print-section]")).map((section) => {
    const height = Math.ceil(section.getBoundingClientRect().height * MM_PER_PX) + 2;
    // A page wider than tall would be printed sideways.
    const pageHeight = Math.max(height, preferences.paperWidth + 1);
    const name = `doc-${section.dataset.printSection}`;
    return `@page ${name} { size: ${preferences.paperWidth}mm ${pageHeight}mm; margin: 0; } [data-print-section="${section.dataset.printSection}"] { page: ${name}; }`;
  });
  const style = target.createElement("style");
  style.dataset.fitPages = "";
  style.textContent = rules.join("\n");
  target.head.append(style);
}
