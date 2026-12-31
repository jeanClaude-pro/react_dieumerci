import test from "node:test";
import assert from "node:assert/strict";
import { FESTIVE_GREETING_CSS, festiveGreetingHtml, festiveStatus } from "../src/utils/festiveGreeting.ts";

const festive = {
  enabled: true, start: "2026-11-10", end: "2027-01-15",
  title: "★ JOYEUX NOËL ★", subtitle: "ET BONNE ANNÉE !", wishes: "Nos meilleurs vœux", year: "2027", message: "Merci de votre confiance",
};

test("the message starts and ends on the published days, in Lubumbashi (UTC+2)", () => {
  assert.equal(festiveStatus(festive, new Date("2026-11-09T21:59:59Z")), "scheduled");
  assert.equal(festiveStatus(festive, new Date("2026-11-09T22:00:00Z")), "active");
  assert.equal(festiveStatus(festive, new Date("2027-01-15T21:59:59Z")), "active");
  assert.equal(festiveStatus(festive, new Date("2027-01-15T22:00:00Z")), "ended");
  assert.equal(festiveStatus(festive, new Date("invalid")), "off");
  assert.equal(festiveStatus({ ...festive, enabled: false }, new Date("2026-12-24T10:00:00Z")), "off");
});

test("the greeting carries the published words, in reading order", () => {
  const html = festiveGreetingHtml(festive, new Date("2026-12-24T10:00:00Z"));
  const order = [festive.title, festive.subtitle, festive.wishes, festive.year, festive.message].map((line) => html.indexOf(line));
  assert.ok(order.every((index, i) => index > 0 && (i === 0 || index > order[i - 1])));
  assert.match(FESTIVE_GREETING_CSS, /\.festive-year \{[^}]*font-size: 24px;[^}]*font-weight: 900;/);
  assert.match(FESTIVE_GREETING_CSS, /text-align: center;/);
});

test("nothing is printed outside the dates, when disabled, or when nothing is published", () => {
  assert.equal(festiveGreetingHtml(festive, new Date("2027-01-16T10:00:00Z")), "");
  assert.equal(festiveGreetingHtml(festive, new Date("2026-11-01T10:00:00Z")), "");
  assert.equal(festiveGreetingHtml({ ...festive, enabled: false }, new Date("2026-12-24T10:00:00Z")), "");
  assert.equal(festiveGreetingHtml(null, new Date("2026-12-24T10:00:00Z")), "");
});
