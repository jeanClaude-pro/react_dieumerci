import { DEFAULT_COUNTRY, splitPhone, toE164, type PhoneParts } from "../phone/countries";

/** What a user gives to an administrator. Every field is optional. */
export interface UserDetails {
  fullName?: string;
  /** YYYY-MM-DD, as typed: a birthday has no time zone. */
  birthDate?: string;
  address?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  hiredOn?: string;
  notes?: string;
}

export type DetailsForm = Required<Omit<UserDetails, "emergencyPhone">> & { emergencyPhone: PhoneParts };
export type DetailsErrors = Partial<Record<"birthDate" | "hiredOn" | "emergencyPhone", string>>;

export const emptyDetails = (from?: UserDetails | null): DetailsForm => ({
  fullName: from?.fullName ?? "",
  birthDate: from?.birthDate ?? "",
  address: from?.address ?? "",
  emergencyName: from?.emergencyName ?? "",
  emergencyPhone: (from?.emergencyPhone && splitPhone(from.emergencyPhone)) || { iso: DEFAULT_COUNTRY, national: "" },
  hiredOn: from?.hiredOn ?? "",
  notes: from?.notes ?? "",
});

/** Today in the shop's calendar (Lubumbashi), YYYY-MM-DD. */
export const shopToday = (now = new Date()) => new Date(now.getTime() + 2 * 3600_000).toISOString().slice(0, 10);

/** Age in full years, or null without a valid past date. */
export function ageOn(birthDate: string | undefined, today = shopToday()): number | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || birthDate >= today) return null;
  return Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (today.slice(5) < birthDate.slice(5) ? 1 : 0);
}

/** What is sent, or the translation keys of what is wrong. The server checks again. */
export function readDetails(form: DetailsForm, today = shopToday()): { details: UserDetails; errors: null } | { details: null; errors: DetailsErrors } {
  const errors: DetailsErrors = {};
  if (form.birthDate && (form.birthDate < "1900-01-01" || form.birthDate >= today)) errors.birthDate = "userDetails.birthDateInvalid";
  if (form.hiredOn && (form.hiredOn < "1900-01-01" || (form.birthDate && form.hiredOn <= form.birthDate))) errors.hiredOn = "userDetails.hiredOnInvalid";
  const phone = form.emergencyPhone.national.trim() ? toE164(form.emergencyPhone) : undefined;
  if (phone === null) errors.emergencyPhone = "phone.invalid";
  if (Object.keys(errors).length) return { details: null, errors };
  const all = { ...form, emergencyPhone: phone ?? "" };
  return { details: Object.fromEntries(Object.entries(all).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)) as UserDetails, errors: null };
}
