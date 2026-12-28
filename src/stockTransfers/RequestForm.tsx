import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Loader2, Plus, Search, Send, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { LoadingState } from "../components/ui/States";
import { createAttemptKey } from "../lib/attemptKey";
import { formatQuantity } from "../utils/inventoryFormat";
import { parseQuantity, transferApi, type Shop, type TransferProduct } from "./api";

const VISIBLE = 8;
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

interface Line { productId: string; name: string; quantity: string }

/** The stock manager chooses a shop and available articles; the server checks everything again. */
export default function RequestForm({ version, onSent }: { version: number; onSent: () => void }) {
  const { t } = useTranslation();
  const [products, setProducts] = useState<TransferProduct[] | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [shopId, setShopId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const attempt = useRef(createAttemptKey());

  useEffect(() => {
    let active = true;
    Promise.all([transferApi.products(), transferApi.shops()])
      .then(([nextProducts, nextShops]) => { if (active) { setProducts(nextProducts); setShops(nextShops); } })
      .catch((reason: Error) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [version, reload]);

  const byId = useMemo(() => new Map((products ?? []).map((product) => [product._id, product])), [products]);
  const results = useMemo(() => {
    const words = plain(search).split(/\s+/).filter(Boolean);
    const chosen = new Set(lines.map((line) => line.productId));
    return (products ?? []).filter((product) => !chosen.has(product._id) && words.every((word) => plain(`${product.name} ${product.category ?? ""}`).includes(word)));
  }, [products, search, lines]);

  const checked = lines.map((line) => {
    const product = byId.get(line.productId);
    const quantity = parseQuantity(line.quantity, product?.whole ?? true);
    const available = product?.available ?? 0;
    const problem = !product ? t("transfers.form.gone")
      : line.quantity === "" ? ""
      : quantity === null ? t(product.whole ? "transfers.form.wholeOnly" : "transfers.form.badQuantity")
      : quantity > available ? t("transfers.form.tooMuch", { available: formatQuantity(available), unit: product.unit })
      : "";
    return { ...line, product, amount: quantity, available, problem, ready: Boolean(product) && quantity !== null && quantity <= available };
  });
  const chosenShop = shops.some((shop) => shop._id === shopId) ? shopId : "";
  const ready = chosenShop !== "" && checked.length > 0 && checked.every((line) => line.ready);

  const setQuantity = (productId: string, quantity: string) => setLines((current) => current.map((line) => (line.productId === productId ? { ...line, quantity } : line)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setError("");
    const body = { shopId: chosenShop, items: checked.map((line) => ({ productId: line.productId, quantity: line.amount! })), note: note.trim() };
    try {
      await transferApi.ask(body, attempt.current.for(body));
      attempt.current.done();
      setLines([]);
      setNote("");
      toast.success(t("transfers.form.sent"));
      onSent();
    } catch (reason) {
      setError((reason as Error).message);
      setReload((value) => value + 1); // the stock shown may be what changed
    } finally {
      setSending(false);
    }
  }

  if (!products && !error) return <div className="dialog-body"><LoadingState /></div>;
  return (
    <form onSubmit={submit} aria-busy={sending} className="transfer-form">
      <div className="dialog-body grid gap-4">
        {shops.length === 0 && products ? <p className="alert alert-warning">{t("transfers.form.noShop")}</p> : (
          <label className="field">
            <span className="field-label">{t("transfers.form.shop")} <span className="req" aria-hidden="true">*</span></span>
            <select className="input" value={chosenShop} onChange={(event) => setShopId(event.target.value)} required>
              <option value="">{t("transfers.form.chooseShop")}</option>
              {shops.map((shop) => <option key={shop._id} value={shop._id}>{shop.name}</option>)}
            </select>
          </label>
        )}

        <section className="grid gap-2" aria-labelledby="transfer-products">
          <h3 id="transfer-products" className="field-label">{t("transfers.form.products")}</h3>
          <div className="transfer-search"><Search aria-hidden="true" />
            <input className="input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label={t("transfers.form.search")} placeholder={t("transfers.form.search")} autoComplete="off" /></div>
          {results.length === 0 ? <p className="field-hint">{t("transfers.form.noProduct")}</p> : <ul className="transfer-products">
            {results.slice(0, VISIBLE).map((product) => (
              <li key={product._id}>
                <button type="button" onClick={() => setLines((current) => [...current, { productId: product._id, name: product.name, quantity: "" }])} aria-label={t("transfers.form.add", { name: product.name })}>
                  <span><strong>{product.name}</strong>{product.category && <small>{product.category}</small>}</span>
                  <span className="num">{t("transfers.form.available", { quantity: formatQuantity(product.available), unit: product.unit })}
                    {product.pending > 0 && <small>{t("transfers.form.alreadyAsked", { quantity: formatQuantity(product.pending) })}</small>}</span>
                  <Plus aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>}
          {results.length > VISIBLE && <p className="field-hint">{t("transfers.form.more", { count: results.length - VISIBLE })}</p>}
        </section>

        {checked.length > 0 && <section className="grid gap-2" aria-labelledby="transfer-lines">
          <h3 id="transfer-lines" className="field-label">{t("transfers.form.chosen", { count: checked.length })}</h3>
          <ul className="transfer-lines">
            {checked.map((line) => (
              <li key={line.productId}>
                <div className="transfer-line-name"><strong>{line.name}</strong>
                  {line.product && <small className="num">{line.ready
                    ? t("transfers.form.after", { from: formatQuantity(line.product.stock), to: formatQuantity(line.product.stock - line.amount!), unit: line.product.unit })
                    : t("transfers.form.available", { quantity: formatQuantity(line.available), unit: line.product.unit })}</small>}
                  {line.problem && <small className="field-error" role="alert">{line.problem}</small>}
                </div>
                <input className="input num" type="text" inputMode={line.product?.whole === false ? "decimal" : "numeric"} autoComplete="off" autoFocus={line.quantity === ""} placeholder="0" value={line.quantity} disabled={sending}
                  onChange={(event) => setQuantity(line.productId, event.target.value)} aria-label={t("transfers.form.quantityOf", { name: line.name })} aria-invalid={line.problem !== "" || undefined} />
                <button type="button" className="btn btn-ghost btn-icon" disabled={sending} aria-label={t("transfers.form.remove", { name: line.name })}
                  onClick={() => setLines((current) => current.filter((item) => item.productId !== line.productId))}><Trash2 aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        </section>}

        <label className="field">
          <span className="field-label">{t("transfers.note")} <span className="opt">{t("common.optional")}</span></span>
          <input className="input" type="text" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} autoComplete="off" />
        </label>
        {error && <div className="alert alert-danger" role="alert"><AlertTriangle aria-hidden="true" /><span>{error}</span></div>}
        <p className="field-hint">{t("transfers.form.explain")}</p>
      </div>
      <footer className="dialog-foot">
        <button type="submit" className="btn btn-primary" disabled={!ready || sending}>{sending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}{t("transfers.form.send")}</button>
      </footer>
    </form>
  );
}
