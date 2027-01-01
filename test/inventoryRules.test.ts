import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isProductSellable, productAvailabilityLabel, stockHealth } from "../src/utils/productAvailability.ts";
import { calendarDays, describePeriod, movePeriod, periodRangeOf } from "../src/utils/dashboardPeriod.ts";
import { canAccessNavigationItem, getMobilePrimaryItems, navigationSections } from "../src/config/navigation.ts";
import type { Role, User } from "../src/types/auth.ts";

test("client sellability mirrors the server rule: active and at least one piece", () => {
  assert.equal(isProductSellable({ stock: 1, status: "active" }), true);
  assert.equal(isProductSellable({ stock: 0, status: "active" }), false);
  assert.equal(isProductSellable({ stock: -2, status: "active" }), false);
  assert.equal(isProductSellable({ stock: 30, status: "inactive" }), false);
  assert.equal(isProductSellable(null), false);
});

test("stock health and labels: exact minimum is low, no minimum never low, inactive wins", () => {
  assert.equal(stockHealth({ stock: 10, minStock: 10 }), "low");
  assert.equal(stockHealth({ stock: 1, minStock: 0 }), "ok");
  assert.equal(stockHealth({ stock: 0, minStock: 0 }), "out");
  assert.deepEqual(productAvailabilityLabel({ stock: 0, minStock: 5, status: "active" }), { label: "En rupture", tone: "danger" });
  assert.deepEqual(productAvailabilityLabel({ stock: 0, minStock: 5, status: "inactive" }), { label: "Inactif", tone: "neutral" });
  assert.deepEqual(productAvailabilityLabel({ stock: 3, minStock: 5, status: "active" }), { label: "Stock faible", tone: "warning" });
});

/** `modules`: chosen by an administrator; without it the role decides. */
const user = (role: Role, modules?: string[]): User => ({ id: role, username: role, email: `${role}@example.com`, role, access: modules?.map((module) => ({ module, actions: [] })) });
const dashboard = navigationSections.flatMap((section) => section.items).find((item) => item.path === "/dashboard")!;

test("a day, a week, a month or a year of the calendar, in the days of Lubumbashi", () => {
  const now = new Date("2026-09-29T08:00:00Z"); // a Tuesday
  const of = (unit: "day" | "week" | "month" | "year" | "all", date = "") => periodRangeOf({ unit, date }, now);
  assert.deepEqual(of("day"), { from: "2026-09-29", to: "2026-09-29" });
  assert.deepEqual(of("day", "2026-02-28"), { from: "2026-02-28", to: "2026-02-28" });
  assert.deepEqual(of("week"), { from: "2026-09-28", to: "2026-09-29" }, "the current week ends today");
  assert.deepEqual(of("week", "2026-09-20"), { from: "2026-09-14", to: "2026-09-20" }, "a Sunday closes its week");
  assert.deepEqual(of("month", "2026-02-11"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(of("year", "2025-07-01"), { from: "2025-01-01", to: "2025-12-31" });
  assert.deepEqual(of("year"), { from: "2026-01-01", to: "2026-09-29" });
  assert.equal(of("day", "2026-09-30"), null, "never the future");
  // 22:30 UTC is already the next day in the shop.
  assert.deepEqual(periodRangeOf({ unit: "day", date: "" }, new Date("2026-09-29T22:30:00Z")), { from: "2026-09-30", to: "2026-09-30" });
});

test("a period is written as a day or as its two dates", () => {
  assert.match(describePeriod({ from: "2026-09-28", to: "2026-09-28" }), /28 sept\. 2026/);
  assert.match(describePeriod({ from: "2026-09-01", to: "2026-09-28" }), /^Du .* au /);
});

test("the arrows move by one period; back on the current one, it follows the clock", () => {
  const now = new Date("2026-03-01T08:00:00Z");
  const back = movePeriod({ unit: "day", date: "" }, -1, now);
  assert.deepEqual(back, { unit: "day", date: "2026-02-28" });
  assert.deepEqual(movePeriod(back, 1, now), { unit: "day", date: "" });
  assert.deepEqual(periodRangeOf(movePeriod({ unit: "month", date: "2026-03-31" }, -1, now), now), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(periodRangeOf(movePeriod({ unit: "year", date: "" }, -1, now), now), { from: "2025-01-01", to: "2025-12-31" });
  assert.deepEqual(periodRangeOf(movePeriod({ unit: "week", date: "2026-01-01" }, -1, now), now), { from: "2025-12-22", to: "2025-12-28" });
});

test("a month is shown in whole weeks, from Monday", () => {
  const days = calendarDays("2026-02");
  assert.deepEqual([days[0], days.at(-1), days.length % 7], ["2026-01-26", "2026-03-01", 0]);
});

test("the Dashboard shows stock figures: administrators only, even with an old grant", () => {
  assert.ok(dashboard);
  assert.equal(canAccessNavigationItem(dashboard, user("admin")), true);
  for (const role of ["manager", "inventory_manager", "cashier_supervisor", "staff"] as Role[]) {
    assert.equal(canAccessNavigationItem(dashboard, user(role)), false, role);
    assert.equal(canAccessNavigationItem(dashboard, user(role, ["/dashboard"])), false, `${role} with grant`);
  }
  assert.deepEqual(getMobilePrimaryItems(user("admin")).map((item) => item.id), ["pos", "sales", "products", "payment-approval"]);
});

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the Dashboard route is guarded by the admin role, not only hidden from navigation", () => {
  const app = read("../src/App.tsx");
  assert.match(app, /path="\/dashboard"[\s\S]{0,120}<RequireRole roles=\{\["admin"\]\}><Dashboard \/>/);
});

test("NewSale lists only sellable products and refreshes them after each sale attempt", () => {
  const newSale = read("../src/pages/NewSale.tsx");
  assert.match(newSale, /\/products\?availability=sellable/);
  assert.match(newSale, /list\.filter\(isProductSellable\)/);
  assert.ok((newSale.match(/fetchSellableProducts\(\)\.then\(setProducts\)/g) || []).length >= 2);
  assert.doesNotMatch(newSale, /fetch\(`\$\{API_BASE\}\/products`/);
});

test("Dashboard figures come from the server aggregation, never from client-side sums", () => {
  const page = read("../src/pages/dashboard/Dashboard.tsx");
  assert.match(page, /dashboard\/summary\?/);
  assert.doesNotMatch(page, /\/sales|\/products\?/);
  assert.doesNotMatch(page, /\.reduce\(/);
});

test("a product edit sends the stock only when the administrator changed it", () => {
  const products = read("../src/pages/products/products.tsx");
  assert.match(products, /const stockChanged = stock !== selectedProduct\.stock/);
  assert.match(products, /stockChanged \? formData : otherFields, stockChanged \? selectedProduct\.stock : undefined/);
  assert.match(products, /expectedStock/);
  assert.doesNotMatch(products, /deleteProduct|method:\s*"DELETE"|Trash2/);
  assert.match(products, /products\?includeInactive=true/);
});

test("history screens share the Fiche de stock calendar and have no show-filters control", () => {
  for (const file of ["../src/pages/history/SalesHistory.tsx", "../src/pages/SortieHistory.tsx"]) {
    const page = read(file);
    assert.match(page, /import PeriodPicker/);
    assert.match(page, /<PeriodPicker/);
    assert.doesNotMatch(page, /showFilters|setShowFilters/);
  }
});

test("chart ticks always enclose the data, including a flat series (regression)", async () => {
  const { niceTicks } = await import("../src/utils/chartScale.ts");
  for (const [min, max] of [[470, 470], [0, 0], [480, 520], [3, 1250], [0.2, 0.9], [-5, 12], [10466, 10468]]) {
    const ticks = niceTicks(min, max);
    assert.ok(ticks.length >= 2, `${min}-${max}: ${ticks}`);
    assert.ok(ticks[0] <= min && ticks[ticks.length - 1] >= max, `${min}-${max}: ${ticks}`);
  }
  assert.deepEqual(niceTicks(470, 470), [400, 600]);
});
