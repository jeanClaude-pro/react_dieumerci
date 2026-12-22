import test from "node:test";
import assert from "node:assert/strict";
import { businessDay, displayStatus, hidesCurrencyGap, parseCash, previewCash } from "../src/cashClosing/logic.ts";
import { checkPassword, passwordStrength } from "../src/account/passwordRules.ts";

test("amounts are read as people type them, and nothing doubtful is accepted", () => {
  assert.equal(parseCash("2500,50", "USD"), 2500.5);
  assert.equal(parseCash(" 4 200 000 ", "FC"), 4200000);
  assert.equal(parseCash("4\u202f200\u00a0000", "FC"), 4200000);
  assert.equal(parseCash("0", "USD"), 0);
  for (const text of ["", "-5", "abc", "1.234", "1e5", "1,2,3", "5000001"]) assert.equal(parseCash(text, "USD"), null, text);
  for (const text of ["10.5", "-1", "20000000001"]) assert.equal(parseCash(text, "FC"), null, text);
});

test("the preview follows the example of the specification", () => {
  assert.deepEqual(previewCash(2500, 4200000, 2800), { fcInUSD: 1500, totalUSD: 4000, totalFC: 11200000 });
  assert.equal(previewCash(1, 1, null), null);
});

test("a balanced total with opposite currency gaps is pointed out", () => {
  assert.equal(hidesCurrencyGap({ outcome: "balanced", nativeDiscrepancyUSD: 100, nativeDiscrepancyFC: -280000 }), true);
  assert.equal(hidesCurrencyGap({ outcome: "balanced", nativeDiscrepancyUSD: 0, nativeDiscrepancyFC: 0 }), false);
  assert.equal(hidesCurrencyGap({ outcome: "shortage", nativeDiscrepancyUSD: -5, nativeDiscrepancyFC: 0 }), false);
});

test("status and day do not depend on the device", () => {
  assert.equal(displayStatus({ status: "validated", carryForwardStatus: "carried_forward" }), "carried");
  assert.equal(displayStatus({ status: "submitted", carryForwardStatus: "none" }), "submitted");
  assert.equal(businessDay("2026-12-22").toISOString(), "2026-12-22T10:00:00.000Z");
});

test("password guidance matches the server rules", () => {
  const user = { username: "Kabila", email: "caisse@shop.test" };
  assert.deepEqual(checkPassword("girafe violette", "girafe violette", "ancien", user), { length: true, notIdentifier: true, different: true, matches: true });
  assert.equal(checkPassword("super-kabila-99", "", "", user).notIdentifier, false);
  assert.equal(checkPassword("court", "court", "", user).length, false);
  assert.equal(checkPassword("identique-ancien", "", "identique-ancien", user).different, false);
  assert.equal(passwordStrength(""), 0);
  assert.equal(passwordStrength("court1!"), 1);
  assert.equal(passwordStrength("aaaaaaaaaaaaaaaa"), 1);
  assert.ok(passwordStrength("girafe violette sous la pluie") > passwordStrength("girafeviolet"));
});
