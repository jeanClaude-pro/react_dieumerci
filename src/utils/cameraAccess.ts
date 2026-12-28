// Client-side camera permission gate. This is a UX/defense-in-depth check —
// the actual receipt approve/verify authorization is enforced server-side
// (see jean-server/routes/sales.js requireReceiptRole) regardless of which
// input method (physical scanner or camera) produced the token. This module
// only decides whether the camera UI/API may be used at all, on either
// "Validation paiement" or "Contrôle paiement" — deliberately admin-only.
import { canDo } from "../access/access.ts";
import type { Role, User } from "../types/auth";

/**
 * Who confirms that the money of an expense was handed over: never the
 * administrator, who validates the expense. Same rule as
 * POST /expenses/payout/scan on the server, which is the one that decides.
 */
export function canScanExpenses(user: Pick<User, "role" | "access"> | null | undefined): boolean {
  return user?.role !== "admin" && canDo(user, "/payment-approval", "expenses");
}

export function canUseCamera(role: Role | null | undefined): boolean {
  return role === "admin";
}
