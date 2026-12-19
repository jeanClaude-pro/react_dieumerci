import { Navigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { EmptyState } from "../components/ui/States";
import { getLandingPath } from "../config/navigation";
import { useAuth } from "../hooks/useAuth";

/** "/" opens the first module of the account; there is no home page. */
export default function Home() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const path = getLandingPath(user);
  if (path) return <Navigate to={path} replace />;
  return <div className="page"><div className="card">
    <EmptyState title={t("states.noModulesTitle")}>{t("states.noModulesBody")}</EmptyState>
  </div></div>;
}
