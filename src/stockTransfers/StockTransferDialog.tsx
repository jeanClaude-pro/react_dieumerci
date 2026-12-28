import { useState } from "react";
import { ArrowRightLeft, ClipboardList, Clock3, PackagePlus, Store, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import Dialog from "../components/ui/Dialog";
import { EmptyState } from "../components/ui/States";
import RequestForm from "./RequestForm";
import ShopList from "./ShopList";
import TransferRequests from "./TransferRequests";

type Tab = "new" | "list" | "shops";

export default function StockTransferDialog({ isAdmin, waiting, focused, version, onClose, onChanged }: {
  isAdmin: boolean;
  /** The user's own request waits for a decision: nothing more can be asked until then. */
  waiting: boolean;
  focused: string | null;
  /** Grows when requests changed, here or elsewhere. */
  version: number;
  onClose: () => void;
  onChanged: (stockMoved: boolean) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>(isAdmin ? "list" : "new");
  const tabs = isAdmin
    ? [["list", ClipboardList, t("transfers.tabs.requests")], ["shops", Store, t("transfers.tabs.shops")]] as const
    : [["new", PackagePlus, t("transfers.tabs.new")], ["list", ClipboardList, t("transfers.tabs.mine")]] as const;
  return (
    <Dialog label={t("transfers.title")} onClose={onClose}>
      <div className="dialog-panel transfer-panel">
        <header className="dialog-head">
          <div>
            <h2 className="dialog-title"><ArrowRightLeft aria-hidden="true" />{t("transfers.title")}</h2>
            <p className="dialog-subtitle">{t(isAdmin ? "transfers.subtitleAdmin" : "transfers.subtitle")}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label={t("common.close")}><X aria-hidden="true" /></button>
        </header>
        <div className="transfer-tabs">
          <div className="segmented" role="radiogroup" aria-label={t("transfers.title")}>
            {tabs.map(([key, Icon, label]) => <button key={key} type="button" role="radio" aria-checked={tab === key} onClick={() => setTab(key)}><Icon aria-hidden="true" />{label}</button>)}
          </div>
        </div>
        {/* Hidden, not removed: a request being written survives a look at the list. */}
        {!isAdmin && <div hidden={tab !== "new" || waiting} className="transfer-tab"><RequestForm version={version} onSent={() => { onChanged(false); setTab("list"); }} /></div>}
        {tab === "new" && waiting && (
          <div className="dialog-body transfer-tab">
            <EmptyState title={t("transfers.waiting.title")} icon={<Clock3 aria-hidden="true" />}>{t("transfers.waiting.body")}</EmptyState>
            <button type="button" className="btn btn-secondary justify-self-center" onClick={() => setTab("list")}><ClipboardList aria-hidden="true" />{t("transfers.waiting.see")}</button>
          </div>
        )}
        {tab === "list" && <div className="dialog-body transfer-tab"><TransferRequests isAdmin={isAdmin} focused={focused} version={version} onChanged={onChanged} /></div>}
        {tab === "shops" && <div className="dialog-body transfer-tab"><ShopList /></div>}
      </div>
    </Dialog>
  );
}
