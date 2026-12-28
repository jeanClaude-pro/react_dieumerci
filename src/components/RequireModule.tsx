import React from "react";
import { useTranslation } from "react-i18next";
import { hasModule } from "../access/access";
import type { ModulePath } from "../access/catalogue";
import { useAuth } from "../hooks/useAuth";
import { PermissionDenied } from "./ui/States";

/** Opens a page to the users who were given its module. */
export const RequireModule: React.FC<React.PropsWithChildren<{ module: ModulePath }>> = ({ module, children }) => {
  const { user, loading } = useAuth();
  const { t } = useTranslation();
  if (loading) return null;
  if (!hasModule(user, module)) return <div className="page"><PermissionDenied>{t("states.deniedPage")}</PermissionDenied></div>;
  return <>{children}</>;
};
