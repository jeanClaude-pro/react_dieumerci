import { useTranslation } from "react-i18next";
import { moduleOf, navigationSections } from "../config/navigation";
import { navLabel } from "../i18n/nav";
import type { Role } from "../types/auth";
import { MODULE_ACTIONS, ROLE_ACCESS } from "./catalogue";

/** What a role allows by default, in the words of the menu: one line per module. */
export default function AccessSummary({ role }: { role: Role }) {
  const { t } = useTranslation();
  // Also what no box describes, and most of it without approval.
  if (role === "admin") return <p className="text-sm text-gray-600">{t("admin.access.adminRole")}</p>;
  const access = ROLE_ACCESS[role];
  const lines = navigationSections.flatMap(({ items }) => items).flatMap((item) => {
    const module = moduleOf(item);
    const actions = module && access[module];
    return actions ? [{ item, actions: MODULE_ACTIONS[module].filter((action) => actions.includes(action)) }] : [];
  });
  if (!lines.length) return <p className="text-sm text-gray-600">{t("admin.access.noModule")}</p>;
  return (
    <ul className="access-summary">
      {lines.map(({ item, actions }) => (
        <li key={item.id}><item.icon aria-hidden="true" /><span><strong>{navLabel(t, item)}</strong>{actions.length > 0 && <small>{actions.map((action) => t(`admin.access.actions.${item.id}.${action}`)).join(" · ")}</small>}</span></li>
      ))}
    </ul>
  );
}
