import test from "node:test";
import assert from "node:assert/strict";
import { COUNTRIES, formatPhone, namedCountries, searchCountries, splitPhone, toE164 } from "../src/phone/countries.ts";

const find = (query: string, language = "fr") => searchCountries(namedCountries(language), query).map((country) => country.iso);

test("the list is complete, unique and named in both languages", () => {
  assert.ok(COUNTRIES.length > 230);
  assert.equal(new Set(COUNTRIES.map((country) => country.iso)).size, COUNTRIES.length);
  for (const { iso, dial } of COUNTRIES) assert.match(`${iso}${dial}`, /^[A-Z]{2}[1-9]\d{0,3}$/);
  for (const language of ["fr", "en"]) for (const country of namedCountries(language)) assert.notEqual(country.name, country.iso);
});

test("a country is found by name, usual name, other language, without accents, or by code", () => {
  assert.equal(find("rdc")[0], "CD");
  assert.equal(find("+243")[0], "CD");
  assert.equal(find("00260")[0], "ZM");
  assert.equal(find("etats unis")[0], "US");
  assert.equal(find("zambia")[0], "ZM");
  assert.equal(find("zambie", "en")[0], "ZM");
  assert.equal(find("cote d'ivoire")[0], "CI");
  assert.deepEqual(find("congo").slice(0, 2).sort(), ["CD", "CG"]);
  assert.deepEqual(find("xyzzy"), []);
});

test("numbers typed the local way become one international number", () => {
  for (const typed of ["0812345678", "812 345 678", "243812345678", "0 81 234 56 78"]) assert.equal(toE164({ iso: "CD", national: typed }), "+243812345678", typed);
  assert.equal(toE164({ iso: "FR", national: "06 12 34 56 78" }), "+33612345678");
  // The 0 belongs to the number in these countries.
  assert.equal(toE164({ iso: "CI", national: "07 12 34 56 78" }), "+2250712345678");
  assert.equal(toE164({ iso: "CG", national: "06 612 3456" }), "+242066123456");
  for (const wrong of ["", "81234567", "81234567890"]) assert.equal(toE164({ iso: "CD", national: wrong }), null, wrong);
});

test("a stored number is split back and shown readably", () => {
  assert.deepEqual(splitPhone("+243812345678"), { iso: "CD", national: "812345678" });
  assert.equal(splitPhone("+14165550100")!.iso, "US");
  assert.equal(splitPhone("+14165550100", "CA")!.iso, "CA");
  assert.equal(splitPhone("0812345678"), null);
  assert.equal(formatPhone("+243812345678"), "+243 812 345 678");
  assert.equal(formatPhone(null), "");
});
