import { formatDate } from "../i18n/format";

/** Noon UTC falls on the same calendar day in every zone the shop works in. */
export const formatBirthDate = (day: string) => formatDate(new Date(`${day}T12:00:00Z`));
