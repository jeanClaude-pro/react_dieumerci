import { escapeHtml } from "../printing/html.ts";

/**
 * Seasonal greeting printed on 80mm thermal receipts. Its texts and its dates are
 * published by the administrator ("Reçus" module, GET /settings/receipt).
 *
 * Presentation only: it never reads or changes receipt data, amounts or
 * payment information. The season is evaluated on the store's business
 * calendar (Lubumbashi, UTC+2, no DST), the same calendar used by
 * utils/businessTimeframe.ts.
 */

export const FESTIVE_TIMEZONE = "Africa/Lubumbashi";

export interface FestiveMessage {
  enabled: boolean;
  /** First and last business day (YYYY-MM-DD), both included. */
  start: string;
  end: string;
  title: string;
  subtitle: string;
  wishes: string;
  /** Printed large. */
  year: string;
  message: string;
}

export type FestiveStatus = "off" | "scheduled" | "active" | "ended";

const businessDayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: FESTIVE_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Business date ("YYYY-MM-DD") of an instant, in the store's timezone. */
export function festiveBusinessDate(now: Date): string {
  const parts = businessDayFormatter.formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function festiveStatus(festive: FestiveMessage, now: Date = new Date()): FestiveStatus {
  if (!festive.enabled || Number.isNaN(now.getTime())) return "off";
  const day = festiveBusinessDate(now);
  return day < festive.start ? "scheduled" : day > festive.end ? "ended" : "active";
}

/**
 * Styles for the greeting block. Scoped to `.festive-greeting` so they cannot
 * affect the rest of the receipt. Black on white only, no backgrounds, sized
 * for the 72mm printable width of 80mm paper.
 */
export const FESTIVE_GREETING_CSS = `
      .festive-greeting {
        margin: 2mm auto 1mm;
        padding: 1.5mm 1mm;
        max-width: 72mm;
        text-align: center;
        color: #000;
        background: transparent;
        border-top: 1px dashed #000;
        border-bottom: 1px dashed #000;
        overflow-wrap: break-word;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      /* The greeting already closes with a dashed rule: avoid doubling it. */
      .festive-greeting + .footer {
        border-top: none;
      }
      .festive-greeting .festive-title {
        font-size: 12px;
        font-weight: bold;
        letter-spacing: 0.5px;
        line-height: 1.3;
      }
      .festive-greeting .festive-subtitle {
        font-size: 11px;
        font-weight: bold;
        line-height: 1.3;
      }
      .festive-greeting .festive-rule {
        width: 24mm;
        margin: 1mm auto;
        border-top: 1px solid #000;
      }
      .festive-greeting .festive-wishes {
        font-size: 10px;
        font-weight: bold;
        line-height: 1.3;
      }
      .festive-greeting .festive-year {
        font-size: 24px;
        font-weight: 900;
        letter-spacing: 3px;
        line-height: 1.15;
        margin: 0.5mm 0;
      }
      .festive-greeting .festive-message {
        font-size: 9.5px;
        font-weight: bold;
        line-height: 1.3;
        margin: 0 auto;
        max-width: 64mm;
      }
`;

/**
 * Greeting markup to insert after the payment information and before the
 * receipt footer. Empty before the first day, after the last one, and when no
 * message is published.
 */
export function festiveGreetingHtml(festive?: FestiveMessage | null, now: Date = new Date()): string {
  if (!festive || festiveStatus(festive, now) !== "active") return "";
  const line = (name: string, text: string) => (text ? `<div class="festive-${name}">${escapeHtml(text)}</div>` : "");
  return `
      <div class="festive-greeting" lang="fr">
        ${line("title", festive.title)}
        ${line("subtitle", festive.subtitle)}
        ${(festive.title || festive.subtitle) && (festive.wishes || festive.year || festive.message) ? '<div class="festive-rule"></div>' : ""}
        ${line("wishes", festive.wishes)}
        ${line("year", festive.year)}
        ${line("message", festive.message)}
      </div>
`;
}
