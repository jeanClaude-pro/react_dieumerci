import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Check, Pencil, Plus, Store, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { EmptyState, LoadingState } from "../components/ui/States";
import { transferApi, type Shop } from "./api";

/** The shops that can receive stock. Administrators only. */
export default function ShopList() {
  const { t } = useTranslation();
  const [shops, setShops] = useState<Shop[] | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    transferApi.shops().then((list) => { if (active) setShops(list); }).catch((reason: Error) => { if (active) { setShops([]); setError(reason.message); } });
    return () => { active = false; };
  }, []);

  const save = async (work: () => Promise<Shop>, message: string, after: () => void) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = await work();
      setShops((current) => [...(current ?? []).filter((shop) => shop._id !== saved._id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      toast.success(message);
      after();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const add = (event: FormEvent) => { event.preventDefault(); if (name.trim().length >= 2) void save(() => transferApi.addShop(name.trim()), t("transfers.shops.added"), () => setName("")); };

  return (
    <div className="grid gap-4">
      <form className="transfer-shop-form" onSubmit={add}>
        <label className="field"><span className="field-label">{t("transfers.shops.name")}</span>
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder="Mitwaba" autoComplete="off" /></label>
        <button type="submit" className="btn btn-primary" disabled={busy || name.trim().length < 2}><Plus aria-hidden="true" />{t("transfers.shops.add")}</button>
      </form>
      {error && <div className="alert alert-danger" role="alert"><AlertTriangle aria-hidden="true" /><span>{error}</span></div>}
      {!shops ? <LoadingState /> : shops.length === 0 ? <EmptyState title={t("transfers.shops.empty")} icon={<Store aria-hidden="true" />}>{t("transfers.shops.emptyHelp")}</EmptyState> : (
        <ul className="transfer-shops">
          {shops.map((shop) => (
            <li key={shop._id}>
              {editing?.id === shop._id ? (
                <form onSubmit={(event) => { event.preventDefault(); void save(() => transferApi.updateShop(shop._id, { name: editing.name.trim() }), t("transfers.shops.saved"), () => setEditing(null)); }}>
                  <input className="input" autoFocus maxLength={80} value={editing.name} onChange={(event) => setEditing({ id: shop._id, name: event.target.value })} aria-label={t("transfers.shops.name")} />
                  <button type="submit" className="btn btn-primary btn-icon" disabled={busy || editing.name.trim().length < 2} aria-label={t("common.save")}><Check aria-hidden="true" /></button>
                  <button type="button" className="btn btn-ghost btn-icon" onClick={() => setEditing(null)} aria-label={t("common.cancel")}><X aria-hidden="true" /></button>
                </form>
              ) : <>
                <span><strong>{shop.name}</strong>{!shop.isActive && <span className="badge">{t("transfers.shops.closed")}</span>}</span>
                <button type="button" className="btn btn-ghost btn-icon" onClick={() => setEditing({ id: shop._id, name: shop.name })} aria-label={t("transfers.shops.rename", { name: shop.name })}><Pencil aria-hidden="true" /></button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void save(() => transferApi.updateShop(shop._id, { isActive: !shop.isActive }), t("transfers.shops.saved"), () => undefined)}>
                  {t(shop.isActive ? "transfers.shops.close" : "transfers.shops.reopen")}</button>
              </>}
            </li>
          ))}
        </ul>
      )}
      <p className="field-hint">{t("transfers.shops.help")}</p>
    </div>
  );
}
