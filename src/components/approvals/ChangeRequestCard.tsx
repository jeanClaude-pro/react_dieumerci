import { AlertTriangle, Check, Clock3, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatDateTime } from "../../i18n/format";
import { roleLabel } from "../../i18n/nav";
import { serverMessage } from "../../i18n/serverMessages";
import { actionLabel, fieldChanges, formatFieldValue, type ChangeRequest } from "../../approvals/changeRequests";

/** One request in the administrator's queue: what is asked, before → after. */
export default function ChangeRequestCard({ request, note, onNote, busy, focused, onDecide }: {
  request: ChangeRequest;
  note: string;
  onNote: (value: string) => void;
  busy: boolean;
  focused: boolean;
  onDecide: (decision: "approved" | "rejected") => void;
}) {
  const { t } = useTranslation();
  const rows = fieldChanges(request);
  const removal = request.after === null || request.after === undefined;
  const title = actionLabel(t, request.action);

  return (
    <article className={`approval-card ${focused ? "is-focused" : ""}`} id={`approval-request-${request._id}`} tabIndex={focused ? -1 : undefined}
      aria-label={`${title}${request.reference ? ` · ${request.reference}` : ""}`}>
      <div className="approval-card-header">
        <div>
          <span className="approval-pending"><Clock3 aria-hidden="true" /> {t("approvals.pending")}</span>
          <h2>{title}{request.reference ? <span className="approval-reference"> · {request.reference}</span> : null}</h2>
          <p>
            {t("approvals.requestedBy")} <strong>{request.requestedByName || "—"}</strong>
            {request.requestedByRole ? <> ({roleLabel(t, request.requestedByRole)})</> : null} · {formatDateTime(request.requestedAt)}
          </p>
        </div>
      </div>

      {request.reason ? <div className="approval-reason"><strong>{t("approvals.requestReason")}</strong><p>{request.reason}</p></div> : null}

      {request.applyError ? (
        <div className="approval-apply-error" role="note">
          <AlertTriangle aria-hidden="true" />
          <p><strong>{t("approvals.applyFailed")}</strong> {serverMessage(request.applyError, request.applyError)}</p>
        </div>
      ) : null}

      {removal ? <p className="approval-removal">{t("approvals.removalWarning")}</p> : null}

      {rows.length > 0 && (
        <>
          <div className="approval-compare-head"><span>{t("approvals.field")}</span><strong>{t("entryHistory.before")}</strong><strong>{t("entryHistory.after")}</strong></div>
          {rows.map((row) => (
            <div className={`approval-value-row ${row.changed ? "is-changed" : ""}`} key={row.field}>
              <strong>{t(`approvals.fields.${row.field}`)}</strong>
              <span>{formatFieldValue(t, row.field, row.before, request.before)}</span>
              <span>{removal ? t("approvals.removed") : formatFieldValue(t, row.field, row.after, request.after)}</span>
            </div>
          ))}
        </>
      )}

      <label className="approval-note">{t("approvals.note")}
        <textarea value={note} onChange={(event) => onNote(event.target.value)} maxLength={500} placeholder={t("approvals.notePlaceholder")} />
      </label>
      <footer className="approval-actions">
        <button type="button" className="reject" disabled={busy} onClick={() => onDecide("rejected")}><X aria-hidden="true" /> {t("sortieHistory.reject")}</button>
        <button type="button" className="approve" disabled={busy} onClick={() => onDecide("approved")}><Check aria-hidden="true" /> {t("approvals.approve")}</button>
      </footer>
    </article>
  );
}
