import test from "node:test";
import assert from "node:assert/strict";
import {
  FESTIVE_GREETING_CSS,
  FESTIVE_LINES,
  FESTIVE_SEASON,
  festiveGreetingHtml,
  isFestiveSeason,
} from "../src/utils/festiveGreeting.ts";

test("festive season follows the Lubumbashi business calendar (UTC+2)", () => {
  assert.deepEqual({ ...FESTIVE_SEASON }, { start: "2026-11-10", end: "2027-01-15" });
  assert.equal(isFestiveSeason(new Date("2026-11-09T21:59:59Z")), false);
  assert.equal(isFestiveSeason(new Date("2026-11-09T22:00:00Z")), true);
  assert.equal(isFestiveSeason(new Date("2027-01-15T21:59:59Z")), true);
  assert.equal(isFestiveSeason(new Date("2027-01-15T22:00:00Z")), false);
  assert.equal(isFestiveSeason(new Date("invalid")), false);
});

test("greeting carries the exact French wording, in reading order", () => {
  const html = festiveGreetingHtml(new Date("2026-12-24T10:00:00Z"));
  const order = [FESTIVE_LINES.title, FESTIVE_LINES.subtitle, FESTIVE_LINES.wishes, FESTIVE_LINES.year, FESTIVE_LINES.message]
    .map((line) => html.indexOf(line));
  assert.ok(order.every((index, i) => index > 0 && (i === 0 || index > order[i - 1])));
  assert.equal(FESTIVE_LINES.title, "★ JOYEUX NOËL ★".normalize("NFC"));
  assert.equal(FESTIVE_LINES.subtitle, "ET BONNE ANNÉE !".normalize("NFC"));
  assert.equal(FESTIVE_LINES.wishes, "Nos meilleurs vœux");
  assert.match(FESTIVE_GREETING_CSS, /\.festive-year \{[^}]*font-size: 24px;[^}]*font-weight: 900;/);
  assert.match(FESTIVE_GREETING_CSS, /text-align: center;/);
});

test("greeting is absent outside the season", () => {
  assert.equal(festiveGreetingHtml(new Date("2027-01-16T10:00:00Z")), "");
  assert.equal(festiveGreetingHtml(new Date("2026-11-01T10:00:00Z")), "");
});
