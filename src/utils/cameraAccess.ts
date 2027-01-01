// Client-side camera permission gate. This is a UX/defense-in-depth check —
// the actual receipt approve/verify authorization is enforced server-side
// (see jean-server/routes/sales.js requireReceiptRole) regardless of which
// input method (physical scanner or camera) produced the token. This module
// only decides whether the camera UI/API may be used at all, on either
// "Validation paiement" or "Contrôle paiement" — deliberately admin-only.
import { canDo } from "../access/access.ts";
import type { Role, User } from "../types/auth";

/**
 * Who scans the papers of expenses and entries: the cashier supervisor, nobody
 * else, even when the module was given to another role. Same rule as
 * POST /expenses/payout/scan and /entries/reception/scan on the server.
 */
export function canScanExpenses(user: Pick<User, "role" | "access"> | null | undefined): boolean {
  return user?.role === "cashier_supervisor" && canDo(user, "/payment-approval", "expenses");
}

export function canUseCamera(role: Role | null | undefined): boolean {
  return role === "admin";
}
