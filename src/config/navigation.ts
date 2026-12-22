import type { ComponentType } from "react";
import {
  ArrowLeftRight, BadgeCheck, Banknote, ChartColumn, CircleArrowDown, CircleArrowUp, ClipboardCheck, FolderDown, FolderUp,
  Landmark, LayoutDashboard, Package, ReceiptText, ScanLine, Shield, ShieldAlert, ShoppingCart, Users,
} from "lucide-react";
import type { User } from "../types/auth";

export interface NavigationItem {
  id: string;
  label: string;
  /** Compact label for the tablet rail and the phone tab bar. */
  shortLabel?: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  path: string;
  permissionPath?: string;
  badge?: number;
  roles?: string[];
  /** Lower numbers win a place in the phone tab bar (max 4, then "Plus"). */
  mobilePriority?: number;
}

export interface NavigationSection {
  /** Stable translation key: nav.sections.<key>. */
  key: string;
  title: string;
  items: NavigationItem[];
}

// Single source of truth for every navigation surface (sidebar, tablet rail,
// phone tab bar and "Plus" sheet). The French texts below
// are the default; screens display nav.items.<id>.* / nav.sections.<key>
// from the active language. The same role table is enforced by the server
// (jean-server/utils/accessPolicy.js): hiding a link never grants or removes
// access on its own.
export const navigationSections: NavigationSection[] = [
  { key: "cash", title: "Caisse", items: [
    { id: "pos", label: "Nouvelle vente", shortLabel: "Vente", icon: ShoppingCart, path: "/new-sale", permissionPath: "/", roles: ["admin", "manager", "cashier_supervisor", "inventory_manager"], mobilePriority: 2 },
    { id: "entry", label: "Entrée de caisse", shortLabel: "Entrée", icon: CircleArrowDown, path: "/entry", roles: ["admin", "cashier_supervisor", "inventory_manager", "manager"], mobilePriority: 6 },
    { id: "sortie", label: "Sortie de caisse", shortLabel: "Sortie", icon: CircleArrowUp, path: "/sortie", roles: ["admin", "cashier_supervisor", "inventory_manager", "manager"], mobilePriority: 7 },
    { id: "taux", label: "Taux d'échange", shortLabel: "Taux", icon: ArrowLeftRight, path: "/rate", roles: ["admin", "manager"] },
  ] },
  { key: "history", title: "Historique", items: [
    { id: "sales", label: "Historique des ventes", shortLabel: "Ventes", icon: ReceiptText, path: "/sales", roles: ["admin", "manager", "cashier_supervisor", "inventory_manager"], mobilePriority: 3 },
    { id: "entryhistory", label: "Historique des entrées", shortLabel: "Entrées", icon: FolderDown, path: "/entryhistory", roles: ["admin", "cashier_supervisor", "inventory_manager", "manager"] },
    { id: "historicsortie", label: "Historique des sorties", shortLabel: "Sorties", icon: FolderUp, path: "/sortiehistory", roles: ["admin", "cashier_supervisor", "inventory_manager", "manager"] },
  ] },
  { key: "stock", title: "Stock & clients", items: [
    { id: "products", label: "Articles", shortLabel: "Articles", icon: Package, path: "/products", roles: ["admin", "manager", "inventory_manager"], mobilePriority: 4 },
    { id: "customers", label: "Clients", shortLabel: "Clients", icon: Users, path: "/customers", roles: ["admin", "manager", "cashier_supervisor"], mobilePriority: 8 },
  ] },
  { key: "control", title: "Contrôle paiement", items: [
    { id: "payment-approval", label: "Validation paiement", shortLabel: "Valider", icon: ScanLine, path: "/payment-approval", roles: ["admin", "cashier_supervisor"], mobilePriority: 5 },
    { id: "payment-verification", label: "Contrôle sortie", shortLabel: "Contrôle", icon: BadgeCheck, path: "/payment-verification", roles: ["admin", "inventory_manager"], mobilePriority: 5 },
  ] },
  { key: "reports", title: "Rapports", items: [
    { id: "reports", label: "Rapports & analytique", shortLabel: "Rapports", icon: ChartColumn, path: "/reports", roles: ["admin"] },
    // The only report open to the cashier supervisor, who writes the counted cash there.
    { id: "cash-closing", label: "Clôture de caisse", shortLabel: "Clôture", icon: Banknote, path: "/reports/cash-closing", roles: ["admin", "cashier_supervisor"], mobilePriority: 5.5 },
  ] },
  { key: "steering", title: "Pilotage", items: [
    { id: "dashboard", label: "Tableau de bord", shortLabel: "Tableau", icon: LayoutDashboard, path: "/dashboard", roles: ["admin"] },
    { id: "remboursements", label: "Remboursements", shortLabel: "Dettes", icon: Landmark, path: "/remboursements", roles: ["admin"] },
    { id: "sale-edit-approvals", label: "Approbation des modifications", shortLabel: "Approbations", icon: ClipboardCheck, path: "/admin/sale-edit-approvals", roles: ["admin"] },
    { id: "audit", label: "Journal d'audit", shortLabel: "Audit", icon: ShieldAlert, path: "/audit", roles: ["admin"] },
    { id: "admin", label: "Administration", shortLabel: "Admin", icon: Shield, path: "/admin", roles: ["admin"] },
  ] },
];

// Role-fixed modules: custom page permissions can never open them to another role.
const fixedRolePaths = new Set(["/admin/sale-edit-approvals", "/payment-approval", "/payment-verification", "/dashboard", "/audit", "/reports/cash-closing"]);

/**
 * Granted explicitly by an administrator. For anyone else than an
 * administrator it opens their own account and password only, and it adds to
 * the role's pages instead of replacing them (same rule on the server).
 */
export const OWN_ACCOUNT_PATH = "/admin";

export function canAccessNavigationItem(item: NavigationItem, user: User | null): boolean {
  if (!user) return false;
  // Mirror existing page-level admin guards without granting new access.
  if (["/customers", "/reports", "/remboursements", "/audit"].includes(item.path) && user.role !== "admin") return false;
  if (!item.roles) return true;
  if (!user?.role) return false;
  if (fixedRolePaths.has(item.path)) return item.roles.includes(user.role);
  const granted = user.permissions ?? [];
  if (item.path === OWN_ACCOUNT_PATH) return user.role === "admin" || granted.includes(OWN_ACCOUNT_PATH);
  const pages = granted.filter(page => page !== OWN_ACCOUNT_PATH);
  if (pages.length > 0) return pages.includes(item.permissionPath || item.path);
  return item.roles.includes(user.role);
}

/** Sections filtered to what this user may open (empty sections removed). */
export function getAccessibleSections(user: User | null): NavigationSection[] {
  return navigationSections
    .map(section => ({ ...section, items: section.items.filter(item => canAccessNavigationItem(item, user)) }))
    .filter(section => section.items.length > 0);
}

/** First module the account may open: where login and "/" lead. Null without any module. */
export function getLandingPath(user: User | null): string | null {
  return getAccessibleSections(user)[0]?.items[0]?.path ?? null;
}

/** Up to four permitted destinations for the phone tab bar. */
export function getMobilePrimaryItems(user: User | null): NavigationItem[] {
  return getAccessibleSections(user)
    .flatMap(section => section.items)
    .filter(item => item.mobilePriority !== undefined)
    .sort((a, b) => (a.mobilePriority ?? 99) - (b.mobilePriority ?? 99))
    .slice(0, 4);
}

export function isNavigationItemActive(pathname: string, item: NavigationItem): boolean {
  return pathname === item.path;
}

export const roleLabels: Record<User["role"], string> = {
  admin: "Administrateur", manager: "Gestionnaire", inventory_manager: "Responsable stock",
  cashier_supervisor: "Superviseur caisse", staff: "Personnel",
};
