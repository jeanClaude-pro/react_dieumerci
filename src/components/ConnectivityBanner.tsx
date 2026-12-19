import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { getConnectivitySnapshot, probeBackend, subscribeConnectivity } from "../lib/connectivity";

export default function ConnectivityBanner() {
  const { t } = useTranslation();
  const { status } = useSyncExternalStore(subscribeConnectivity, getConnectivitySnapshot);
  if (status === "connected") return null;

  return (
    <div className={`connectivity-banner connectivity-${status}`} role="status" aria-live="polite">
      <span>{t(`connectivity.${status}`)}</span>
      {(status === "offline" || status === "unavailable") && (
        <button type="button" onClick={() => void probeBackend()}>{t("connectivity.retry")}</button>
      )}
    </div>
  );
}
