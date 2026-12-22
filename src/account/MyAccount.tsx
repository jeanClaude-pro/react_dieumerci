import { useCallback, useEffect, useState } from "react";
import { Shield, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../hooks/useAuth";
import PageHeader from "../components/ui/PageHeader";
import { ErrorState, Skeleton } from "../components/ui/States";
import { formatDateTime } from "../i18n/format";
import { roleLabel } from "../i18n/nav";
import { formatPhone } from "../phone/countries";
import { request } from "../lib/request";
import PasswordForm from "./PasswordForm";

interface Account {
  user: { username: string; email: string; phone?: string | null; role: string; isActive?: boolean; createdAt?: string };
  security: { passwordChangedAt: string | null };
}

/** Own identity (read-only) and password: also a tab of the administrator's panel. */
export function AccountPanel() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    request<Account>("GET", "/auth/account").then(({ data }) => setAccount(data)).catch((reason: Error) => setError(reason.message));
  }, []);
  useEffect(load, [load]);

  const row = (label: string, value: React.ReactNode) => <div><dt>{label}</dt><dd>{value}</dd></div>;
  const shown = account?.user ?? user;
  return (
    <div className="account-grid">
      <section className="card" aria-labelledby="account-identity">
        <header className="card-header"><h2 id="account-identity" className="section-title"><UserRound className="inline-icon" aria-hidden="true" />{t("account.title")}</h2></header>
        <dl className="debt-list">
          {row(t("account.username"), shown?.username)}
          {row(t("account.email"), <span className="break-all">{shown?.email}</span>)}
          {row(t("phone.label"), shown?.phone ? <span className="num">{formatPhone(shown.phone)}</span> : t("phone.missing"))}
          {row(t("account.role"), <span className="badge">{roleLabel(t, shown?.role ?? "")}</span>)}
          {row(t("account.passwordChanged"), account
            ? account.security.passwordChangedAt ? formatDateTime(account.security.passwordChangedAt) : t("account.neverChanged")
            : error ? "—" : <Skeleton className="h-4 w-28" />)}
        </dl>
        <p className="field-hint px-5 pb-4">{t("account.readOnly")}</p>
      </section>
      <section className="card" aria-labelledby="account-security">
        <header className="card-header">
          <div>
            <h2 id="account-security" className="section-title"><Shield className="inline-icon" aria-hidden="true" />{t("account.security")}</h2>
            <p className="section-help">{t("account.password.title")}</p>
          </div>
        </header>
        <div className="card-body">
          {error ? <ErrorState action={<button type="button" className="btn btn-secondary" onClick={load}>{t("common.retry")}</button>}>{error}</ErrorState> : <PasswordForm />}
        </div>
      </section>
    </div>
  );
}

/** What the Administration module is for someone who is not an administrator. */
export default function MyAccount() {
  const { t } = useTranslation();
  return (
    <div className="page page-narrow">
      <PageHeader eyebrow={t("nav.items.admin.label")} icon={<Shield aria-hidden="true" />} title={t("account.title")} description={t("account.subtitle")} />
      <AccountPanel />
    </div>
  );
}
