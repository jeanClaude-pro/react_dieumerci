import test from "node:test";
import assert from "node:assert/strict";
import { canAccessNavigationItem, navigationSections } from "../src/config/navigation.ts";
import type { Role, User } from "../src/types/auth.ts";

const item = (path: string) => navigationSections.flatMap((section) => section.items).find((entry) => entry.path === path)!;
/** `modules`: chosen by an administrator; without it the role decides. */
const user = (role: Role, modules?: string[]): User => ({ id: role, username: role, email: `${role}@example.com`, role, access: modules?.map((module) => ({ module, actions: [] })) });

test("every module can be given to another role, and taken from its own", () => {
  assert.equal(canAccessNavigationItem(item("/payment-approval"), user("cashier_supervisor")), true);
  assert.equal(canAccessNavigationItem(item("/payment-approval"), user("inventory_manager")), false);
  assert.equal(canAccessNavigationItem(item("/payment-approval"), user("inventory_manager", ["/payment-approval"])), true);
  assert.equal(canAccessNavigationItem(item("/payment-approval"), user("cashier_supervisor", [])), false);
  assert.equal(canAccessNavigationItem(item("/payment-verification"), user("inventory_manager")), true);
});

test("Administration belongs to administrators; no grant opens it", () => {
  for (const role of ["manager", "inventory_manager", "cashier_supervisor", "staff"] as Role[]) {
    assert.equal(canAccessNavigationItem(item("/admin"), user(role)), false);
    assert.equal(canAccessNavigationItem(item("/admin"), user(role, ["/admin"])), false);
  }
  assert.equal(canAccessNavigationItem(item("/sales"), user("manager", ["/entry", "/admin"])), false);
  assert.equal(canAccessNavigationItem(item("/admin"), user("admin", ["/sales"])), true);
});

test("cash closing opens for the cashier supervisor without the reports", () => {
  assert.equal(canAccessNavigationItem(item("/reports/cash-closing"), user("cashier_supervisor")), true);
  assert.equal(canAccessNavigationItem(item("/reports"), user("cashier_supervisor")), false);
  assert.equal(canAccessNavigationItem(item("/reports/cash-closing"), user("manager")), false);
  assert.equal(canAccessNavigationItem(item("/reports/cash-closing"), user("manager", ["/reports/cash-closing"])), true);
});

test("the modules chosen for a user replace those of the role", () => {
  const manager = user("manager", ["/sales"]);
  assert.equal(canAccessNavigationItem(item("/sales"), manager), true);
  assert.equal(canAccessNavigationItem(item("/entry"), manager), false);
});

test("default role navigation remains available when nothing was chosen", () => {
  assert.equal(canAccessNavigationItem(item("/new-sale"), user("admin")), true);
  assert.equal(canAccessNavigationItem(item("/products"), user("manager")), true);
  assert.equal(canAccessNavigationItem(item("/sales"), user("cashier_supervisor")), true);
  assert.equal(canAccessNavigationItem(item("/products"), user("inventory_manager")), true);
  assert.equal(canAccessNavigationItem(item("/sales"), user("staff")), false);
});
