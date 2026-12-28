import type { Role } from "../types/auth";

/**
 * The modules an administrator can open to a user, and the actions of each.
 * Copy of jean-server/utils/accessCatalogue.js, which is the one that decides:
 * its test (moduleAccess.test.js) refuses any difference between the two.
 * A module is named by its page; "/" is "Nouvelle vente".
 */
export const MODULE_ACTIONS = {
  "/": ["sell", "price", "transfer"],
  "/entry": [],
  "/sortie": [],
  "/rate": ["propose"],
  "/sales": ["edit", "print"],
  "/entryhistory": [],
  "/sortiehistory": ["edit", "delete", "print"],
  "/products": ["create", "restock"],
  "/customers": [],
  "/payment-approval": ["expenses"],
  "/payment-verification": [],
  "/reports": [],
  "/reports/cash-closing": [],
  "/remboursements": ["create", "loan"],
} as const satisfies Record<string, readonly string[]>;

export type ModulePath = keyof typeof MODULE_ACTIONS;
export type ActionOf<M extends ModulePath> = (typeof MODULE_ACTIONS)[M][number];
/** { module: [actions] }: a module that is absent is closed. */
export type AccessMap = Partial<Record<ModulePath, readonly string[]>>;

const SHOP_FLOOR: AccessMap = {
  "/": ["sell", "price"],
  "/entry": [],
  "/sortie": [],
  "/sales": ["edit", "print"],
  "/entryhistory": [],
  "/sortiehistory": ["edit", "delete", "print"],
};

/** What each role may do until an administrator chooses otherwise for a user. */
export const ROLE_ACCESS: Record<Role, AccessMap> = {
  admin: MODULE_ACTIONS,
  manager: { ...SHOP_FLOOR, "/rate": ["propose"], "/products": [] },
  inventory_manager: { ...SHOP_FLOOR, "/": ["sell", "price", "transfer"], "/products": [], "/payment-verification": [] },
  cashier_supervisor: { ...SHOP_FLOOR, "/payment-approval": ["expenses"], "/reports/cash-closing": [] },
  staff: {},
};
