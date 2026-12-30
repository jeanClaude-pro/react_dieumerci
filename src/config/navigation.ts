import type { ComponentType } from "react";
import {
  ArrowLeftRight, BadgeCheck, Banknote, ChartColumn, CircleArrowDown, CircleArrowUp, ClipboardCheck, FolderDown, FolderUp,
  Landmark, LayoutDashboard, Package, ReceiptText, ScanLine, ScanSearch, Shield, ShieldAlert, ShoppingCart, Users,
} from "lucide-react";
import type { User } from "../types/auth";
import { hasModule, isModule } from "../access/access.ts";
import type { ModulePath } from "../access/catalogue";

export interface NavigationItem {
  id: string;
  label: string;
  /** Compact label for the tablet rail and the phone tab bar. */
  shortLabel?: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  path: string;
  /** The module it opens, when it is not named by the path. */
  module?: ModulePath;
  badge?: number;
  /** Never given to anybody else. */
  adminOnly?: boolean;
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
// from the active language. Who sees what comes from src/access; the server
// (jean-server/utils/accessPolicy.js) enforces it: hiding a link never grants
// or removes access on its own.
export const navigationSections: NavigationSection[] = [
  { key: "cash", title: "Caisse", items: [
    { id: "pos", label: "Nouvelle vente", shortLabel: "Vente", icon: ShoppingCart, path: "/new-sale", module: "/", mobilePriority: 2 },
    { id: "entry", label: "Entrée de caisse", shortLabel: "Entrée", icon: CircleArrowDown, path: "/entry", mobilePriority: 6 },
    { id: "sortie", label: "Sortie de caisse", shortLabel: "Sortie", icon: CircleArrowUp, path: "/sortie", mobilePriority: 7 },
    { id: "taux", label: "Taux d'échange", shortLabel: "Taux", icon: ArrowLeftRight, path: "/rate" },
  ] },
  { key: "history", title: "Historique", items: [
    { id: "sales", label: "Historique des ventes", shortLabel: "Ventes", icon: ReceiptText, path: "/sales", mobilePriority: 3 },
    { id: "entryhistory", label: "Historique des entrées", shortLabel: "Entrées", icon: FolderDown, path: "/entryhistory" },
    { id: "historicsortie", label: "Historique des sorties", shortLabel: "Sorties", icon: FolderUp, path: "/sortiehistory" },
    { id: "receipt-search", label: "Rechercher un reçu", shortLabel: "Chercher", icon: ScanSearch, path: "/receipt-search", adminOnly: true },
  ] },
  { key: "stock", title: "Stock & clients", items: [
    { id: "products", label: "Articles", shortLabel: "Articles", icon: Package, path: "/products", mobilePriority: 4 },
    { id: "customers", label: "Clients", shortLabel: "Clients", icon: Users, path: "/customers", mobilePriority: 8 },
  ] },
  { key: "control", title: "Contrôle paiement", items: [
    { id: "payment-approval", label: "Validation paiement", shortLabel: "Valider", icon: ScanLine, path: "/payment-approval", mobilePriority: 5 },
    { id: "payment-verification", label: "Contrôle sortie", shortLabel: "Contrôle", icon: BadgeCheck, path: "/payment-verification", mobilePriority: 5 },
  ] },
  { key: "reports", title: "Rapports", items: [
    { id: "reports", label: "Rapports & analytique", shortLabel: "Rapports", icon: ChartColumn, path: "/reports" },
    // By default the cashier supervisor's only report: the counted cash is written there.
    { id: "cash-closing", label: "Clôture de caisse", shortLabel: "Clôture", icon: Banknote, path: "/reports/cash-closing", mobilePriority: 5.5 },
  ] },
  { key: "steering", title: "Pilotage", items: [
    { id: "dashboard", label: "Tableau de bord", shortLabel: "Tableau", icon: LayoutDashboard, path: "/dashboard", adminOnly: true },
    { id: "remboursements", label: "Remboursements", shortLabel: "Dettes", icon: Landmark, path: "/remboursements" },
    { id: "sale-edit-approvals", label: "Approbation des modifications", shortLabel: "Approbations", icon: ClipboardCheck, path: "/admin/sale-edit-approvals", adminOnly: true },
    { id: "audit", label: "Journal d'audit", shortLabel: "Audit", icon: ShieldAlert, path: "/audit", adminOnly: true },
    { id: "admin", label: "Administration", shortLabel: "Admin", icon: Shield, path: "/admin", adminOnly: true },
  ] },
];

/** The module behind a menu entry; null for the administrators' own pages. */
export function moduleOf(item: NavigationItem): ModulePath | null {
  if (item.adminOnly) return null;
  const path = item.module ?? item.path;
  return isModule(path) ? path : null;
}

export function canAccessNavigationItem(item: NavigationItem, user: User | null): boolean {
  if (!user?.role) return false;
  const module = moduleOf(item);
  return module ? hasModule(user, module) : user.role === "admin";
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
