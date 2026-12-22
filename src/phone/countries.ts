/**
 * Countries and their calling codes. Names come from the browser in the
 * active language (Intl.DisplayNames), so they need no translation file.
 */
const DATA =
  "AC247 AD376 AE971 AF93 AG1268 AI1264 AL355 AM374 AO244 AR54 AS1684 AT43 AU61 AW297 AX358 AZ994 BA387 BB1246 BD880 BE32 BF226 BG359 BH973 BI257 BJ229 BL590 " +
  "BM1441 BN673 BO591 BQ599 BR55 BS1242 BT975 BW267 BY375 BZ501 CA1 CC61 CD243 CF236 CG242 CH41 CI225 CK682 CL56 CM237 CN86 CO57 CR506 CU53 CV238 CW599 CX61 CY357 " +
  "CZ420 DE49 DJ253 DK45 DM1767 DO1 DZ213 EC593 EE372 EG20 EH212 ER291 ES34 ET251 FI358 FJ679 FK500 FM691 FO298 FR33 GA241 GB44 GD1473 GE995 GF594 GG44 GH233 GI350 " +
  "GL299 GM220 GN224 GP590 GQ240 GR30 GT502 GU1671 GW245 GY592 HK852 HN504 HR385 HT509 HU36 ID62 IE353 IL972 IM44 IN91 IO246 IQ964 IR98 IS354 IT39 JE44 JM1 JO962 " +
  "JP81 KE254 KG996 KH855 KI686 KM269 KN1869 KP850 KR82 KW965 KY1345 KZ7 LA856 LB961 LC1758 LI423 LK94 LR231 LS266 LT370 LU352 LV371 LY218 MA212 MC377 MD373 ME382 " +
  "MF590 MG261 MH692 MK389 ML223 MM95 MN976 MO853 MP1670 MQ596 MR222 MS1664 MT356 MU230 MV960 MW265 MX52 MY60 MZ258 NA264 NC687 NE227 NF672 NG234 NI505 NL31 NO47 " +
  "NP977 NR674 NU683 NZ64 OM968 PA507 PE51 PF689 PG675 PH63 PK92 PL48 PM508 PR1 PS970 PT351 PW680 PY595 QA974 RE262 RO40 RS381 RU7 RW250 SA966 SB677 SC248 SD249 " +
  "SE46 SG65 SH290 SI386 SJ47 SK421 SL232 SM378 SN221 SO252 SR597 SS211 ST239 SV503 SX1721 SY963 SZ268 TC1649 TD235 TG228 TH66 TJ992 TK690 TL670 TM993 TN216 TO676 " +
  "TR90 TT1868 TV688 TW886 TZ255 UA380 UG256 US1 UY598 UZ998 VA39 VC1784 VE58 VG1284 VI1340 VN84 VU678 WF681 WS685 XK383 YE967 YT262 ZA27 ZM260 ZW263";

export interface Country { iso: string; dial: string }
export interface NamedCountry extends Country { name: string; search: string }

export const COUNTRIES: Country[] = DATA.split(" ").map((item) => ({ iso: item.slice(0, 2), dial: item.slice(2) }));
export const DEFAULT_COUNTRY = "CD";
/** Shown first: the shop's country, its neighbours and usual partners. */
export const FREQUENT = ["CD", "ZM", "CG", "AO", "TZ", "RW", "BI", "UG", "KE", "ZA", "CN", "AE"];

const byIso = new Map(COUNTRIES.map((country) => [country.iso, country]));
export const countryOf = (iso: string): Country => byIso.get(iso) ?? byIso.get(DEFAULT_COUNTRY)!;
// Several countries share a code: the largest one is assumed.
const MAIN: Record<string, string> = { "1": "US", "7": "RU", "39": "IT", "44": "GB", "47": "NO", "61": "AU", "212": "MA", "262": "RE", "358": "FI", "590": "GP", "599": "CW" };
// In these countries the leading 0 is part of the number, even from abroad.
const KEEPS_ZERO = new Set(["BJ", "CG", "CI", "IT", "SM", "VA"]);
// Names people type that differ from the official one.
const ALIASES: Record<string, string> = {
  CD: "rdc drc rd congo dr congo republique democratique kinshasa lubumbashi zaire", CG: "brazzaville republique du congo", CI: "ivory coast", US: "usa america amerique",
  GB: "uk angleterre england", AE: "dubai emirats uae", ZA: "south africa afrique du sud", CN: "chine china", TR: "turquie turkey", NL: "hollande holland", CZ: "tchequie", KR: "coree du sud", CH: "suisse",
};
const SHORT_NAME: Record<string, Record<string, string>> = { fr: { CD: "RD Congo", CG: "Congo-Brazzaville" }, en: { CD: "DR Congo", CG: "Congo-Brazzaville" } };

export const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’.-]/g, " ");
export const flagOf = (iso: string) => String.fromCodePoint(...[...iso].map((letter) => 0x1f1a5 + letter.charCodeAt(0)));

const cache = new Map<string, NamedCountry[]>();
/** All countries, sorted by name in the given language. Built once per language. */
export function namedCountries(language: string): NamedCountry[] {
  const lang = language.startsWith("en") ? "en" : "fr";
  const known = cache.get(lang);
  if (known) return known;
  const names = (locale: string) => { try { return new Intl.DisplayNames([locale], { type: "region" }); } catch { return null; } };
  const shown = names(lang);
  const other = names(lang === "fr" ? "en" : "fr");
  const list = COUNTRIES.map((country) => {
    const name = SHORT_NAME[lang][country.iso] ?? shown?.of(country.iso) ?? country.iso;
    return { ...country, name, search: fold(`${name} ${other?.of(country.iso) ?? ""} ${ALIASES[country.iso] ?? ""} ${country.iso}`) };
  }).sort((a, b) => a.name.localeCompare(b.name, lang));
  cache.set(lang, list);
  return list;
}

/** By name (either language, accents ignored), ISO letters or calling code. */
export function searchCountries(list: NamedCountry[], query: string): NamedCountry[] {
  const digits = query.replace(/[^\d]/g, "").replace(/^00/, "");
  if (digits) return list.filter((country) => country.dial.startsWith(digits)).sort((a, b) => a.dial.length - b.dial.length);
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const starts = (country: NamedCountry) => (fold(country.name).startsWith(words[0]) ? 0 : 1);
  return list.filter((country) => words.every((word) => country.search.split(/\s+/).some((part) => part.startsWith(word)))).sort((a, b) => starts(a) - starts(b));
}

export interface PhoneParts { iso: string; national: string }

/** "+243812345678" → country and national part. Null when no code matches. */
export function splitPhone(value: string, preferred?: string): PhoneParts | null {
  const digits = value.replace(/[^\d+]/g, "").replace(/^00/, "+");
  if (!digits.startsWith("+")) return null;
  const rest = digits.slice(1);
  const wanted = preferred ? byIso.get(preferred) : undefined;
  for (let size = 4; size >= 1; size -= 1) {
    const dial = rest.slice(0, size);
    if (dial.length < size) continue;
    const found = wanted?.dial === dial ? wanted : MAIN[dial] ? byIso.get(MAIN[dial]) : COUNTRIES.find((country) => country.dial === dial);
    if (found) return { iso: found.iso, national: rest.slice(size) };
  }
  return null;
}

/** Full international number, or null while it is not complete. */
export function toE164({ iso, national }: PhoneParts): string | null {
  const { dial } = countryOf(iso);
  let digits = national.replace(/\D/g, "");
  if (iso === "CD" && /^0*243\d{9}$/.test(digits)) digits = digits.replace(/^0*243/, "");
  if (!KEEPS_ZERO.has(iso)) digits = digits.replace(/^0+/, "");
  // Congolese numbers always have nine digits: a missing one is caught here.
  if (iso === "CD" ? digits.length !== 9 : digits.length < 4) return null;
  const phone = `+${dial}${digits}`;
  return /^\+[1-9]\d{6,14}$/.test(phone) ? phone : null;
}

/** "+243 812 345 678" for display. */
export function formatPhone(value?: string | null): string {
  const parts = value ? splitPhone(value) : null;
  if (!parts) return value ?? "";
  return `+${countryOf(parts.iso).dial} ${parts.national.replace(/(\d{3})(?=\d{3})/g, "$1 ").replace(/ (\d{1})$/, "$1")}`;
}
