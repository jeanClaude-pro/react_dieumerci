import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock3, ShieldCheck, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../hooks/useAuth";
import { serverUrl } from "../../utils/constants";
import { formatDateTime } from "../../i18n/format";
import { APPROVALS_CHANGED_EVENT, actionLabel, type ChangeRequest } from "../../approvals/changeRequests";

const VISIBLE = 4;

/**
 * For a non-administrator: the modifications they asked for on this page and
 * what the administrator decided. Hidden for administrators and when empty.
 */
export default function MyChangeRequests({ resourceType }: { resourceType: "expense" | "exchangeRate" | "sale" | "user" | "cashClosing" }) {
  const { t } = useTranslation();
  const { token, user } = useAuth();
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [expanded, setExpanded] = useState(false);
  const isAdmin = user?.role === "admin";

  const load = useCallback(async () => {
    if (!token || isAdmin) return;
    try {
      const response = await fetch(`${serverUrl}/approvals/mine?resourceType=${resourceType}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return;
      const body = await response.json().catch(() => ({}));
      setRequests(Array.isArray(body.data) ? body.data : []);
    } catch {
      /* informative panel only */
    }
  }, [token, isAdmin, resourceType]);

  useEffect(() => {
    void load();
    const refresh = () => { void load(); };
    window.addEventListener(APPROVALS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(APPROVALS_CHANGED_EVENT, refresh);
  }, [load]);

  if (isAdmin || requests.length === 0) return null;
  const pending = requests.filter((request) => request.status === "pending" || request.status === "applying").length;
  const shown = expanded ? requests : requests.slice(0, VISIBLE);

  return (
    <section className="card my-requests" aria-labelledby="my-requests-title">
      <header className="my-requests-head">
        <ShieldCheck aria-hidden="true" />
        <div>
          <h2 id="my-requests-title">{t("approvals.mine.title")}</h2>
          <p>{pending > 0 ? t("approvals.mine.pendingCount", { count: pending }) : t("approvals.mine.allDecided")}</p>
        </div>
      </header>
      <ul className="my-requests-list">
        {shown.map((request) => {
          const decided = request.status === "approved" || request.status === "rejected";
          const Icon = request.status === "approved" ? CheckCircle2 : request.status === "rejected" ? XCircle : Clock3;
          return (
            <li key={request._id} className={`my-request is-${request.status === "applying" ? "pending" : request.status}`}>
              <Icon aria-hidden="true" />
              <div>
                <strong>{actionLabel(t, request.action)}{request.reference ? ` · ${request.reference}` : ""}</strong>
                <span>
                  {t(`approvals.mine.status.${request.status === "applying" ? "pending" : request.status}`)}
                  {decided && request.reviewedByName ? ` · ${t("approvals.mine.by", { name: request.reviewedByName })}` : ""}
                  {" · "}{formatDateTime(decided && request.reviewedAt ? request.reviewedAt : request.requestedAt)}
                </span>
                {decided && request.reviewNote ? <em>“{request.reviewNote}”</em> : null}
              </div>
            </li>
          );
        })}
      </ul>
      {requests.length > VISIBLE && (
        <button type="button" className="btn btn-ghost btn-sm my-requests-more" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
          {expanded ? t("approvals.mine.showLess") : t("approvals.mine.showAll", { count: requests.length })}
        </button>
      )}
    </section>
  );
}
