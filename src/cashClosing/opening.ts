import type { TFunction } from "i18next";
import { shortDay } from "./format";

/** What a day starts with, and why (jean-server/utils/openingState.js). */
export interface OpeningState {
  state: "carried" | "not_carried" | "rejected" | "put_aside" | "empty" | "waiting" | "none";
  closingDate: string | null;
  by: string | null;
  destinationDate?: string;
}

/** One sentence, so that a day starting at zero never looks like a missing figure. */
export const openingReason = (t: TFunction, opening?: OpeningState | null): string =>
  opening ? t(`reports.openingState.${opening.state}`, {
    closing: opening.closingDate ? shortDay(opening.closingDate) : "",
    destination: opening.destinationDate ? shortDay(opening.destinationDate) : "",
    by: opening.by || "—",
  }) : "";
