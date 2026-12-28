import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useLiveRefresh } from "../lib/live";
import { transferApi } from "./api";
import StockTransferDialog from "./StockTransferDialog";

/**
 * "Transfert de stock" in New sale. The stock manager asks for stock to be
 * sent to another shop; the administrator sees how many requests wait and
 * decides. Other roles see nothing, and the server refuses them.
 */
export default function StockTransferButton({ onStockChanged }: { onStockChanged: () => void }) {
  const { user } = useAuth();
  if (user?.role !== "admin" && user?.role !== "inventory_manager") return null;
  return <TransferEntry isAdmin={user.role === "admin"} onStockChanged={onStockChanged} />;
}

function TransferEntry({ isAdmin, onStockChanged }: { isAdmin: boolean; onStockChanged: () => void }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  // Opened from a notification: /new-sale?transfer=<id>.
  const requested = params.get("transfer");
  const focused = requested && /^[a-f0-9]{24}$/.test(requested) ? requested : null;
  const [opened, setOpened] = useState(false);
  const [pending, setPending] = useState(0);
  const [version, setVersion] = useState(0);

  const count = useCallback(async () => {
    try {
      setPending((await transferApi.list({ status: "pending", limit: "1" })).pendingCount || 0);
    } catch { /* the number is only a help: the list says the error */ }
  }, []);
  useEffect(() => { void count(); }, [count]);
  useLiveRefresh(["transfers"], () => { setVersion((value) => value + 1); void count(); onStockChanged(); });

  const close = () => {
    setOpened(false);
    if (requested) setParams((current) => { const next = new URLSearchParams(current); next.delete("transfer"); return next; }, { replace: true });
  };
  return <>
    <button type="button" className={`btn ${isAdmin && pending > 0 ? "btn-primary" : "btn-secondary"}`} onClick={() => setOpened(true)}>
      <ArrowRightLeft aria-hidden="true" />{t("transfers.title")}
      {pending > 0 && <span className="transfer-count" aria-label={t("transfers.pendingCount", { count: pending })}>{pending}</span>}
    </button>
    {(opened || focused) && <StockTransferDialog isAdmin={isAdmin} focused={focused} version={version} onClose={close}
      onChanged={(stockMoved) => { setVersion((value) => value + 1); void count(); if (stockMoved) onStockChanged(); }} />}
  </>;
}
