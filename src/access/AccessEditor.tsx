import { useState } from "react";
import { AlertTriangle, Check, Lock, RefreshCw, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { moduleOf, navigationSections } from "../config/navigation";
import { navLabel, roleLabel, sectionTitle } from "../i18n/nav";
import type { ModuleAccess, Role } from "../types/auth";
import { toList, toMap } from "./access";
import { MODULE_ACTIONS, ROLE_ACCESS, type AccessMap, type ModulePath } from "./catalogue";

const same = (a: AccessMap | null, b: AccessMap | null) => JSON.stringify(a && toList(a)) === JSON.stringify(b && toList(b));

/**
 * The administrator ticks the modules a user may open — grouped and named as
 * in the menu — and, under each, what the user may do there. Until something
 * is chosen the role decides; the boxes then show what the role gives.
 * Mount it with a key per user: the choice in progress belongs to one person.
 */
export default function AccessEditor({ user, onSave }: {
  user: { username: string; role: Role; access: ModuleAccess[] | null };
  /** Resolves to an error message, or null once the server has saved. */
  onSave: (access: ModuleAccess[] | null) => Promise<string | null>;
}) {
  const { t } = useTranslation();
  const saved = user.access ? toMap(user.access) : null;
  const byRole = ROLE_ACCESS[user.role];
  const [chosen, setChosen] = useState<AccessMap | null>(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shown = chosen ?? byRole;
  const changed = !same(chosen, saved);

  if (user.role === "admin") return <div className="alert alert-info" role="note"><Lock aria-hidden="true" /><span>{t("admin.access.adminHasAll", { name: user.username })}</span></div>;

  /** The papers of expenses and entries are scanned by the cashier supervisor only: no box for the others. */
  const offered = (module: ModulePath) => MODULE_ACTIONS[module].filter((action) => action !== "expenses" || user.role === "cashier_supervisor");
  const toggleModule = (module: ModulePath) => {
    const { [module]: open, ...others } = shown;
    // Opened as the role has it; otherwise looking only, to be completed below.
    setChosen(open ? others : { ...others, [module]: byRole[module] ?? (module === "/" ? ["sell"] : []) });
  };
  const toggleAction = (module: ModulePath, action: string) => {
    const actions = shown[module] ?? [];
    const next = actions.includes(action) ? actions.filter((one) => one !== action) : [...actions, action];
    // A price is typed in a sale: without sales the box means nothing.
    setChosen({ ...shown, [module]: module === "/" && !next.includes("sell") ? next.filter((one) => one !== "price") : next });
  };
  const save = async () => {
    if (busy || !changed) return;
    setBusy(true);
    setError("");
    const problem = await onSave(chosen && toList(chosen));
    if (problem) setError(problem);
    setBusy(false);
  };

  return (
    <form className="access-editor" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset className="access-mode" disabled={busy}>
        <legend className="sr-only">{t("admin.access.mode")}</legend>
        <label className={`choice-card ${chosen ? "" : "is-checked"}`}>
          <input type="radio" name="access-mode" checked={!chosen} onChange={() => setChosen(null)} />
          <span><strong>{t("admin.access.byRole", { role: roleLabel(t, user.role) })}</strong><small>{t("admin.access.byRoleHint")}</small></span>
        </label>
        <label className={`choice-card ${chosen ? "is-checked" : ""}`}>
          <input type="radio" name="access-mode" checked={Boolean(chosen)} onChange={() => setChosen(saved ?? { ...byRole })} />
          <span><strong>{t("admin.access.custom")}</strong><small>{t("admin.access.customHint")}</small></span>
        </label>
      </fieldset>

      {navigationSections.map((section) => {
        const items = section.items.flatMap((item) => { const module = moduleOf(item); return module ? [{ item, module }] : []; });
        const title = sectionTitle(t, section);
        return (
          <fieldset key={section.key} className="access-section" disabled={busy}>
            <legend>{title}</legend>
            <div className="access-modules">
              {items.map(({ item, module }) => {
                const open = Boolean(shown[module]);
                const Icon = item.icon;
                return (
                  <div key={module} className={`access-module ${open ? "is-open" : ""}`}>
                    <label className="access-module-head">
                      <input type="checkbox" checked={open} onChange={() => toggleModule(module)} aria-describedby={`access-${item.id}`} />
                      <Icon aria-hidden="true" />
                      <span><strong>{navLabel(t, item)}</strong><small id={`access-${item.id}`}>{t(`admin.access.modules.${item.id}`)}</small></span>
                    </label>
                    {offered(module).length > 0 && (
                      <ul className="access-actions" aria-label={t("admin.access.actionsOf", { module: navLabel(t, item) })}>
                        {offered(module).map((action) => (
                          <li key={action}>
                            <label>
                              <input type="checkbox" checked={open && Boolean(shown[module]?.includes(action))} onChange={() => toggleAction(module, action)}
                                disabled={!open || (action === "price" && !shown["/"]?.includes("sell"))} />
                              <span>{t(`admin.access.actions.${item.id}.${action}`)}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
        );
      })}

      <p className="access-reserved"><Lock aria-hidden="true" /><span>{t("admin.access.reserved")}</span></p>
      {shown["/reports/cash-closing"] && shown["/reports"] && (
        <div className="alert alert-warning" role="note"><AlertTriangle aria-hidden="true" /><span>{t("admin.access.closingWarning")}</span></div>
      )}
      {chosen && Object.keys(chosen).length === 0 && (
        <div className="alert alert-warning" role="note"><AlertTriangle aria-hidden="true" /><span>{t("admin.access.nothing", { name: user.username })}</span></div>
      )}
      {error && <div className="alert alert-danger" role="alert"><AlertTriangle aria-hidden="true" /><span>{error}</span></div>}

      <div className="access-foot">
        <span role="status">{changed ? t("admin.access.unsaved") : t("admin.access.atOnce")}</span>
        <button type="button" className="btn btn-secondary" disabled={busy || !changed} onClick={() => { setChosen(saved); setError(""); }}><Undo2 aria-hidden="true" />{t("common.cancel")}</button>
        <button type="submit" className="btn btn-primary" disabled={busy || !changed}>
          {busy ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}{busy ? t("common.saving") : t("common.save")}
        </button>
      </div>
    </form>
  );
}
