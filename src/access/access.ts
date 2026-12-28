import type { ModuleAccess, User } from "../types/auth";
import { MODULE_ACTIONS, ROLE_ACCESS, type AccessMap, type ActionOf, type ModulePath } from "./catalogue.ts";

// What the screens show. The server checks every request by itself
// (jean-server/utils/accessPolicy.js): a button shown by mistake would only
// lead to a refusal.

type Who = Pick<User, "role" | "access"> | null | undefined;

export const isModule = (path: string): path is ModulePath => Object.hasOwn(MODULE_ACTIONS, path);

export const toMap = (list: readonly ModuleAccess[]): AccessMap =>
  Object.fromEntries(list.filter(({ module }) => isModule(module)).map(({ module, actions }) => [module, actions]));

/** As stored: in the order of the menu, actions in the order of the catalogue. */
export const toList = (access: AccessMap): ModuleAccess[] =>
  (Object.keys(MODULE_ACTIONS) as ModulePath[]).filter((module) => access[module])
    .map((module) => ({ module, actions: MODULE_ACTIONS[module].filter((action) => access[module]!.includes(action)) }));

export function accessOf(user: Who): AccessMap {
  if (!user?.role) return {};
  if (user.role === "admin") return ROLE_ACCESS.admin;
  return user.access ? toMap(user.access) : ROLE_ACCESS[user.role] ?? {};
}

export const hasModule = (user: Who, module: ModulePath): boolean => Boolean(accessOf(user)[module]);

export const canDo = <M extends ModulePath>(user: Who, module: M, action: ActionOf<M>): boolean =>
  accessOf(user)[module]?.includes(action) ?? false;
