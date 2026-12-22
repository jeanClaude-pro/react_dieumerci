import { formatDate, formatFC, formatUSD } from "../i18n/format";
import { businessDay } from "./logic";

export const longDay = (date: string) => formatDate(businessDay(date), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const shortDay = (date: string) => formatDate(businessDay(date));

export const signedUSD = (value: number) => (value > 0 ? `+${formatUSD(value)}` : value < 0 ? `−${formatUSD(Math.abs(value))}` : formatUSD(0));
export const signedFC = (value: number) => (value > 0 ? `+${formatFC(value)}` : value < 0 ? `−${formatFC(Math.abs(value))}` : formatFC(0));
