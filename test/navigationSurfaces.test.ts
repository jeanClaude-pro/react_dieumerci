import test from "node:test";
import assert from "node:assert/strict";
import {
  canAccessNavigationItem,
  getAccessibleSections,
  getLandingPath,
  getMobilePrimaryItems,
  navigationSections,
} from "../src/config/navigation.ts";
import type { Role, User } from "../src/types/auth.ts";

/** `modules`: chosen by an administrator; without it the role decides. */
const user = (role: Role, modules?: string[]): User => ({ id: role, username: role, email: `${role}@example.com`, role, access: modules?.map((module) => ({ module, actions: [] })) });
const allItems = navigationSections.flatMap((section) => section.items);
const ids = (u: User) => getAccessibleSections(u).flatMap((section) => section.items).map((item) => item.id);

test("every navigation surface is derived from the single access rule", () => {
  for (const role of ["admin", "manager", "inventory_manager", "cashier_supervisor", "staff"] as Role[]) {
    const u = user(role);
    assert.deepEqual(ids(u), allItems.filter((item) => canAccessNavigationItem(item, u)).map((item) => item.id));
    for (const item of getMobilePrimaryItems(u)) assert.equal(canAccessNavigationItem(item, u), true);
  }
});

test("phone tab bar shows at most four permitted destinations", () => {
  for (const role of ["admin", "manager", "inventory_manager", "cashier_supervisor", "staff"] as Role[]) {
    assert.ok(getMobilePrimaryItems(user(role)).length <= 4);
  }
  assert.deepEqual(getMobilePrimaryItems(user("admin")).map((item) => item.id), ["pos", "sales", "products", "payment-approval"]);
});

test("the cashier supervisor finds the cash closing in the reports, and in the phone tab bar", () => {
  const cashier = user("cashier_supervisor");
  assert.deepEqual(getAccessibleSections(cashier).find((section) => section.key === "reports")?.items.map((item) => item.id), ["cash-closing"]);
  assert.ok(getMobilePrimaryItems(cashier).some((item) => item.id === "cash-closing"));
  for (const role of ["manager", "inventory_manager", "staff"] as Role[]) assert.ok(!ids(user(role)).includes("cash-closing"));
});

test("restricted modules stay hidden from roles that cannot open them", () => {
  const cashier = ids(user("cashier_supervisor"));
  assert.ok(!cashier.includes("reports"));
  assert.ok(!cashier.includes("admin"));
  assert.ok(!cashier.includes("customers"));
  assert.ok(!cashier.includes("products"));
  assert.ok(cashier.includes("payment-approval"));
  assert.ok(!ids(user("manager")).includes("payment-approval"));
});

test("the new sale launcher keeps the historical '/' module name", () => {
  const pos = allItems.find((item) => item.id === "pos")!;
  assert.equal(pos.path, "/new-sale");
  assert.equal(canAccessNavigationItem(pos, user("manager", ["/"])), true);
  assert.equal(canAccessNavigationItem(pos, user("manager", ["/sales"])), false);
});

test("there is no home page: every account lands on a module it may open", () => {
  assert.ok(!allItems.some((item) => item.path === "/"));
  assert.equal(getLandingPath(user("admin")), "/new-sale");
  assert.equal(getLandingPath(user("cashier_supervisor")), "/new-sale");
  assert.equal(getLandingPath(user("manager", ["/sales", "/products"])), "/sales");
  assert.equal(getLandingPath(user("staff")), null);
  assert.equal(getLandingPath(null), null);
});
