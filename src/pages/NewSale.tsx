import PageHeader from "../components/ui/PageHeader";
import ExchangeRateChip from "../components/ui/ExchangeRateChip";
import { EmptyState } from "../components/ui/States";
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useMemo, useState, useRef } from "react";
import { formatReceiptDateGMT2 } from "../utils/dateUtils";
import { useAuth } from "../hooks/useAuth";
import { AlertTriangle, CheckCircle2, IdCard, Loader2, Lock, Minus, Package, PackageX, Plus, Search, Send, ShoppingCart, Trash2, UserRound, XCircle } from "lucide-react";
import { serverUrl } from "../utils/constants";
import {
  canAddCartQuantity,
  createPriceSnapshot,
  getSaleFcTotal,
  type PriceSnapshot,
  type SaleCurrency,
} from "../utils/salePricing";
import { buildSaleCustomer, isSaleCustomerValid, receiptCustomerName } from "../utils/saleCustomer";
import { isProductSellable, stockHealth } from "../utils/productAvailability";
import { useTranslation } from "react-i18next";
import { formatFC, formatUSD } from "../i18n/format";
import { tr } from "../i18n/translate";
import { serverMessage } from "../i18n/serverMessages";
import PrintStatus from "../components/printing/PrintStatus";
import SalePrintButtons from "../components/printing/SalePrintButtons";
import { loadPrintPreferences, type SaleDocumentSelection } from "../printing/printPreferences";
import { requestReceiptToken } from "../printing/receiptAuthorization";
import { useShop } from "../printing/shop";
import { createReceiptQr } from "../printing/receiptQr";
import { buildSaleDocument, saleDocumentKinds, type SaleReceiptData } from "../printing/saleDocuments";
import { salePdf } from "../printing/receiptPdf";
import { usePrintJob } from "../printing/usePrintJob";
import { useReceiptPdf } from "../printing/useReceiptPdf";
import { canDo } from "../access/access";
import StockTransferButton from "../stockTransfers/StockTransferButton";

interface Product {
  _id: string;
  name: string;
  sku?: string;
  /** Received by administrators only (the server keeps it from the others). */
  stock?: number;
  availability?: "in" | "low" | "out";
  price?: number;
  status?: "active" | "inactive";
}

interface CartItem extends PriceSnapshot {
  productId: string;
  name: string;
  quantity: number;
  // USD remains the receipt/API compatibility currency.
  unitPrice: number;
  total: number;
}

interface ExchangeRate {
  rate: number;
  effectiveFrom: string;
  lastUpdated: string;
}

/** The sale just recorded, kept in memory so that it prints without the network. */
interface RecordedSale {
  id: string;
  receiptToken?: string;
  receipt: SaleReceiptData;
  /** Documents already handed to a print dialog: another copy needs the server's authorization. */
  opened: Set<string>;
}

const API_BASE = serverUrl;

type UiPayment = "cash" | "mpesa" | "card" | "bank" | "other";
type ModelPayment = "cash" | "card" | "transfer" | "other";

function uiToModelPayment(pm: UiPayment): ModelPayment {
  if (pm === "cash") return "cash";
  if (pm === "card") return "card";
  if (pm === "mpesa" || pm === "bank") return "transfer";
  return "other";
}

async function readJsonSafe(res: Response) {
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  const text = await res.text();
  return { __nonJson: true, text };
}

// Only products that can be sold right now (active, stock > 0). The server
// filters and still rejects any sale of an unavailable product; the client
// filter only protects against a stale or older server response.
async function fetchSellableProducts(): Promise<Product[]> {
  const res = await fetch(`${API_BASE}/products?availability=sellable`, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${localStorage.getItem("token") || ""}`,
    },
  });
  const data = await readJsonSafe(res);
  if (!res.ok) {
    const msg =
      (data as any)?.error ||
      (data as any)?.text ||
      tr("newSale.productsFailed", "Chargement des articles impossible ({{status}})", { status: res.status });
    throw new Error(serverMessage(msg));
  }
  const list: Product[] = Array.isArray((data as any)?.products)
    ? (data as any).products
    : Array.isArray(data) && !(data as any).__nonJson
    ? (data as any)
    : [];
  return list.filter(isProductSellable);
}

export default function NewSale() {
  const { t } = useTranslation();
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const submittingRef = useRef(false);
  const saleAttemptIdRef = useRef<string | null>(null);
  const [recordedSale, setRecordedSale] = useState<RecordedSale | null>(null);
  const { state: printState, busy: printBusy, run: runPrintJob } = usePrintJob();
  const pdf = useReceiptPdf();
  const [exchangeRate, setExchangeRate] = useState<ExchangeRate | null>(null);
  const [loadingRate, setLoadingRate] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [showSearchResults, setShowSearchResults] = useState(false);
  const shopSettings = useShop();
  const searchRef = useRef<HTMLDivElement>(null);

  // Get the current user from your auth context
  const { user: currentUser } = useAuth();

  // Given by the administrator; the server applies the same rules.
  const canEditPrice = canDo(currentUser, "/", "price");
  const canSell = canDo(currentUser, "/", "sell");

  const [form, setForm] = useState({
    productId: "",
    quantity: "",
    unitPrice: "",
    priceInFC: "",
    customerName: "",
    customerPhone: "",
    // Ordinary counter sales are walk-in: selected by default.
    isWalkIn: true,
    paymentMethod: "cash" as UiPayment,
    currencyMode: "usd" as "usd" | "fc",
    priceSource: "USD" as SaleCurrency,
  });

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Presentation only: keyboard highlight in article search, feedback anchor.
  const [activeResult, setActiveResult] = useState(-1);
  const feedbackRef = useRef<HTMLDivElement>(null);
  // Phones only: what is typed, or the cart and its payment. Wider screens show both.
  const [pane, setPane] = useState<"entry" | "cart">("entry");

  // Check if user is admin
  const isAdmin = currentUser?.role === "admin";

  // Close search results when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowSearchResults(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Load exchange rate
  const loadExchangeRate = async () => {
    try {
      setLoadingRate(true);
      const response = await fetch(`${API_BASE}/exchange-rates/current`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token') || ''}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setExchangeRate(data);
        return data as ExchangeRate;
      } else {
        console.warn('Failed to load exchange rate');
      }
    } catch (error) {
      console.error('Error loading exchange rate:', error);
    } finally {
      setLoadingRate(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    
    async function loadInitialData() {
      setLoadingProducts(true);
      setError(null);
      
      try {
        // Load products and exchange rate concurrently
        await Promise.all([
          loadProducts(),
          loadExchangeRate(),
        ]);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || tr("newSale.loadFailed", "Chargement initial impossible"));
      } finally {
        if (!cancelled) setLoadingProducts(false);
      }
    }

    async function loadProducts() {
      try {
        const list = await fetchSellableProducts();
        if (!cancelled) setProducts(list);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || tr("newSale.loadProductsFailed", "Chargement des articles impossible"));
      }
    }

    loadInitialData();
    return () => {
      cancelled = true;
    };
  }, []);

  // A transfer to another shop took stock out: show what is left, quietly.
  const refreshProducts = async () => {
    try {
      setProducts(await fetchSellableProducts());
    } catch { /* the server checks the stock of every sale anyway */ }
  };

  const product = useMemo(
    () => products.find((p) => p._id === form.productId),
    [products, form.productId]
  );

  // Filter products based on search term
  const filteredProducts = useMemo(() => {
    if (!searchTerm.trim()) return products;
    return products.filter(product =>
      product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (product.sku && product.sku.toLowerCase().includes(searchTerm.toLowerCase()))
    );
  }, [products, searchTerm]);

  const quantity = parseInt(form.quantity) || 0;
  const enteredPrice =
    parseFloat(form.priceSource === "FC" ? form.priceInFC : form.unitPrice) || 0;
  const currentPrice = useMemo<PriceSnapshot | null>(() => {
    if (enteredPrice <= 0) return null;

    try {
      return createPriceSnapshot(
        enteredPrice,
        form.priceSource,
        exchangeRate?.rate
      );
    } catch {
      return null;
    }
  }, [enteredPrice, exchangeRate?.rate, form.priceSource]);
  const cartTotal = cart.reduce((sum, item) => sum + item.total, 0);
  const cartOriginalTotals = cart.reduce(
    (totals, item) => {
      totals[item.enteredCurrency] += item.enteredPrice * item.quantity;
      return totals;
    },
    { USD: 0, FC: 0 }
  );

  const isFormValid = cart.length > 0 && isSaleCustomerValid(form);

  function handleChange(
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  }

  // Switching customer type keeps the required receipt name; a walk-in never
  // keeps a phone or creates a customer-registry record.
  function setCustomerType(isWalkIn: boolean) {
    setForm((f) =>
      f.isWalkIn === isWalkIn
        ? f
        : { ...f, isWalkIn, customerPhone: isWalkIn ? "" : f.customerPhone }
    );
  }

  // Handle product selection from search
  const handleProductSelect = (selectedProduct: Product) => {
    setForm(prev => ({
      ...prev,
      productId: selectedProduct._id,
      unitPrice: selectedProduct.price ? selectedProduct.price.toString() : "",
      priceInFC:
        selectedProduct.price && exchangeRate
          ? Math.round(selectedProduct.price * exchangeRate.rate).toString()
          : "",
      priceSource: "USD",
    }));
    setSearchTerm(selectedProduct.name);
    setShowSearchResults(false);
  };

  // Handle search input change
  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchTerm(e.target.value);
    setShowSearchResults(true);
    if (!e.target.value) {
      setForm(prev => ({ ...prev, productId: "" }));
    }
  };

  // Keyboard support for the article search (combobox pattern).
  useEffect(() => setActiveResult(-1), [searchTerm, showSearchResults]);
  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setShowSearchResults(true);
      setActiveResult((index) => Math.min(index + 1, filteredProducts.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveResult((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && showSearchResults && filteredProducts[activeResult]) {
      event.preventDefault();
      handleProductSelect(filteredProducts[activeResult]);
    } else if (event.key === "Escape") {
      setShowSearchResults(false);
    }
  };

  // Bring feedback into view: the checkout button may be far below it.
  useEffect(() => {
    if (message || error) feedbackRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [message, error]);

  // Check if adding to cart would result in negative stock
  const checkStockAfterAdd = (productId: string, quantityToAdd: number): boolean => {
    const productToCheck = products.find(p => p._id === productId);
    if (!productToCheck) return false;
    // Not known to this user: the server checks when the sale is validated.
    if (productToCheck.stock === undefined) return true;

    // Calculate current stock minus what's already in cart
    const currentCartQuantity = cart
      .filter(item => item.productId === productId)
      .reduce((sum, item) => sum + item.quantity, 0);
    
    return canAddCartQuantity(
      productToCheck.stock,
      currentCartQuantity,
      quantityToAdd
    );
  };

  // Toggle between USD and FC input modes
  const toggleCurrencyMode = () => {
    setForm(prev => ({
      ...prev,
      currencyMode: prev.currencyMode === "usd" ? "fc" : "usd",
    }));
  };

  const handleUsdPriceChange = (value: string) => {
    const usdPrice = parseFloat(value);
    setForm((prev) => ({
      ...prev,
      unitPrice: value,
      priceInFC:
        exchangeRate && Number.isFinite(usdPrice)
          ? Math.round(usdPrice * exchangeRate.rate).toString()
          : "",
      priceSource: "USD",
    }));
  };

  const handleFcPriceChange = (value: string) => {
    const fcPrice = parseFloat(value);
    setForm((prev) => ({
      ...prev,
      priceInFC: value,
      unitPrice:
        exchangeRate && Number.isFinite(fcPrice)
          ? (fcPrice / exchangeRate.rate).toString()
          : "",
      priceSource: "FC",
    }));
  };

  // Populate a missing equivalent when the rate arrives without changing
  // which manually entered currency owns the price.
  useEffect(() => {
    if (!exchangeRate) return;

    setForm((prev) => {
      if (prev.priceSource === "USD" && prev.unitPrice && !prev.priceInFC) {
        return {
          ...prev,
          priceInFC: Math.round(
            parseFloat(prev.unitPrice) * exchangeRate.rate
          ).toString(),
        };
      }

      if (prev.priceSource === "FC" && prev.priceInFC && !prev.unitPrice) {
        return {
          ...prev,
          unitPrice: (
            parseFloat(prev.priceInFC) / exchangeRate.rate
          ).toString(),
        };
      }

      return prev;
    });
  }, [exchangeRate]);

  // Administrators see the exact quantity; the others only whether there is some.
  const renderStockInfo = (product: Product): { label: string; tone: "success" | "warning" | "danger" } => {
    if (isAdmin) return { label: t("newSale.stockCount", { count: product.stock ?? 0 }), tone: !product.stock ? "danger" : product.stock <= 5 ? "warning" : "success" };
    const health = stockHealth(product);
    if (health === "out") return { label: t("newSale.stockOut"), tone: "danger" };
    if (health === "low") return { label: t("newSale.stockLow"), tone: "warning" };
    return { label: t("newSale.inStock"), tone: "success" };
  };

  // Available-stock message for the selected article, by role.
  const renderAvailableStockMessage = (product: Product, quantity: number) => {
    const canAddToCart = product && quantity > 0 && checkStockAfterAdd(product._id, quantity);
    
    if (isAdmin) {
      // Admin sees exact numbers
      const currentCartQuantity = cart
        .filter(item => item.productId === product._id)
        .reduce((sum, item) => sum + item.quantity, 0);
      
      const availableStock = (product.stock ?? 0) - currentCartQuantity;
      
      return (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600 num" aria-live="polite">
          <span>{t("newSale.available")} <strong className="text-gray-900">{product.stock}</strong></span>
          {currentCartQuantity > 0 && (
            <span className="text-blue-700">{t("newSale.alreadyInCart", { count: currentCartQuantity })}</span>
          )}
          {quantity > 0 && (
            <span className={`inline-flex items-center gap-1 ${canAddToCart ? "text-green-700" : "text-red-700"}`}>
              {canAddToCart ? <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> : <XCircle className="w-4 h-4" aria-hidden="true" />}
              {t("newSale.remainingAfter")}{" "}
              {availableStock - quantity >= 0
                ? availableStock - quantity
                : t("newSale.notEnough")}
            </span>
          )}
        </div>
      );
    } else {
      // No figure, not even a hint that a quantity would fit: the answer comes with the sale.
      const health = stockHealth(product);
      const status = health === "out"
        ? { tone: "danger", text: t("newSale.outOfStock") }
        : health === "low" ? { tone: "warning", text: t("newSale.stockLow") } : { tone: "success", text: t("newSale.inStock") };
      const Icon = status.tone === "success" ? CheckCircle2 : status.tone === "warning" ? AlertTriangle : XCircle;
      return (
        <span className={`badge badge-${status.tone}`} aria-live="polite">
          <Icon aria-hidden="true" />{status.text}
        </span>
      );
    }
  };

  function handleAddToCart() {
    // Comprehensive validation
    if (!product) {
      setError(t("newSale.selectProduct"));
      return;
    }

    if (quantity <= 0) {
      setError(t("newSale.qtyPositive"));
      return;
    }

    if (!currentPrice) {
      setError(t("newSale.pricePositive"));
      return;
    }

    // Check if adding this quantity would result in negative stock
    if (!checkStockAfterAdd(product._id, quantity)) {
      setError(t("newSale.insufficient"));
      return;
    }

    // Clear any previous errors
    setError(null);

    const unitPrice = currentPrice.priceUSD;

    // Check if product with same ID AND same price already exists in cart
    const existingItemIndex = cart.findIndex(
      (item) =>
        item.productId === product._id &&
        item.enteredCurrency === currentPrice.enteredCurrency &&
        item.enteredPrice === currentPrice.enteredPrice &&
        item.exchangeRate === currentPrice.exchangeRate
    );

    if (existingItemIndex >= 0) {
      // Update existing item (same product + same price)
      const updatedCart = [...cart];
      updatedCart[existingItemIndex] = {
        ...updatedCart[existingItemIndex],
        quantity: updatedCart[existingItemIndex].quantity + quantity,
        total:
          (updatedCart[existingItemIndex].quantity + quantity) *
          updatedCart[existingItemIndex].unitPrice,
      };
      setCart(updatedCart);
    } else {
      // Add new item (either different product OR same product but different price)
      setCart([
        ...cart,
        {
          productId: product._id,
          name: product.name,
          quantity,
          unitPrice,
          total: quantity * unitPrice,
          ...currentPrice,
        },
      ]);
    }

    // Ready for the next article: nothing of this one stays behind an empty search.
    setForm((f) => ({ ...f, productId: "", quantity: "", unitPrice: "", priceInFC: "", priceSource: "USD" }));
    setSearchTerm("");
    // With a keyboard the next article is typed at once; on a phone the keyboard would hide the total.
    if (window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) searchRef.current?.querySelector("input")?.focus();
    setShowSearchResults(false); // opens again at the first letter
  }

  function removeFromCart(index: number) {
    const newCart = [...cart];
    newCart.splice(index, 1);
    setCart(newCart);

  }

  // Cart quantity stepper: same stock guard and line-total formula as
  // adding the same article again with handleAddToCart.
  function changeCartQuantity(index: number, delta: 1 | -1) {
    const item = cart[index];
    if (!item) return;
    const nextQuantity = item.quantity + delta;
    if (nextQuantity < 1) return;
    if (delta > 0 && !checkStockAfterAdd(item.productId, delta)) {
      setError(t("newSale.insufficient"));
      return;
    }
    setError(null);
    const updatedCart = [...cart];
    updatedCart[index] = {
      ...item,
      quantity: nextQuantity,
      total: nextQuantity * item.unitPrice,
    };
    setCart(updatedCart);
  }

  function authHeader(): Record<string, string> {
    const token = localStorage.getItem("token") || "";
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  // Printing is independent of the recorded sale: a failure here only changes
  // the print status, and printing again never sends the sale again.
  const printSale = (sale: RecordedSale, selection: SaleDocumentSelection) =>
    runPrintJob(
      `sale:${sale.id}:${selection}`,
      async () => {
        if (saleDocumentKinds(selection).some((kind) => sale.opened.has(kind))) {
          const currentToken = await requestReceiptToken(sale.id, localStorage.getItem("token") || "");
          if (currentToken !== sale.receiptToken) throw new Error(t("printing.error.saleChanged"));
        }
        const qr = await createReceiptQr(sale.receiptToken);
        return buildSaleDocument(t, sale.receipt, qr, selection);
      },
      (sectionIds) => sectionIds.forEach((id) => sale.opened.add(id)),
    );

  /** Another copy of the receipt: always authorized and journaled by the server. */
  const sendSalePDF = (sale: RecordedSale) => pdf.send(async () => {
    const token = await requestReceiptToken(sale.id, localStorage.getItem("token") || "");
    if (token !== sale.receiptToken) throw new Error(t("printing.error.saleChanged"));
    return salePdf(t, sale.receipt, await createReceiptQr(token));
  });

  /** The rate in force changed: the cart follows it, and the cashier checks again. */
  async function followRate() {
    const rate = (await loadExchangeRate())?.rate;
    if (!rate) return;
    setCart((current) => current.map((item) => {
      const price = createPriceSnapshot(item.enteredPrice, item.enteredCurrency, rate);
      return { ...item, ...price, unitPrice: price.priceUSD, total: price.priceUSD * item.quantity };
    }));
  }

  async function handleSale(e: React.FormEvent) {
    e.preventDefault();
    if (!isFormValid || submittingRef.current) return;

    submittingRef.current = true;
    setSubmitting(true);
    setMessage(null);
    setError(null);

    try {
      saleAttemptIdRef.current ||= crypto.randomUUID();
      const body = {
        // Walk-in: receipt name only (no phone, no customer record).
        customer: buildSaleCustomer(form),
        isWalkIn: form.isWalkIn,
        items: cart.map((item) => ({
          productId: item.productId,
          name: item.name,
          quantity: item.quantity,
          price: item.unitPrice,
          enteredPrice: item.enteredPrice,
          enteredCurrency: item.enteredCurrency,
          priceUSD: item.priceUSD,
          priceFC: item.priceFC,
          exchangeRate: item.exchangeRate,
        })),
        subtotal: cartTotal,
        total: cartTotal,
        paymentMethod: uiToModelPayment(form.paymentMethod),
        salesPerson: currentUser?.username || "unknown",
        exchangeRate: cart[0]?.exchangeRate ?? exchangeRate?.rate,
      };

      const res = await fetch(`${API_BASE}/sales`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Idempotency-Key": saleAttemptIdRef.current,
          ...authHeader(),
        },
        body: JSON.stringify(body),
      });

      // Once the server accepted the sale, nothing below may report a failure
      // or keep the cart: the cashier would record the same sale twice.
      const data: any = res.ok
        ? await readJsonSafe(res).catch(() => ({}))
        : await readJsonSafe(res);
      if (!res.ok) {
        // A definitive client refusal is safe to correct and submit as a new
        // operation. Keep the key after 5xx/network ambiguity for reconciliation.
        if (res.status < 500) saleAttemptIdRef.current = null;
        if (data?.code === "RATE_CHANGED") await followRate();
        const msg =
          (data as any)?.error ||
          (data as any)?.text ||
          t("newSale.failedStatus", { status: res.status });
        throw new Error(serverMessage(msg));
      }

      const receiptNumber = String(data.saleId || data._id || "");
      saleAttemptIdRef.current = null;
      const sale: RecordedSale = {
        id: String(data._id || receiptNumber),
        receiptToken: data.receiptToken,
        opened: new Set(),
        receipt: {
          ...shopSettings,
          customerName: receiptCustomerName(form),
          customerPhone: form.isWalkIn ? "" : form.customerPhone,
          // What the server recorded, not what the page had.
          items: Array.isArray(data.items) && data.items.length ? data.items : cart,
          subtotal: data.subtotal ?? cartTotal,
          total: data.total ?? cartTotal,
          paymentMethod: form.paymentMethod,
          salesPerson: data.salesPerson || currentUser?.username || "Agent",
          date: formatReceiptDateGMT2(data.createdAt),
          receiptNumber,
        },
      };
      setRecordedSale(sale);

      // Reset form and cart
      setForm({
        productId: "",
        quantity: "",
        unitPrice: "",
        priceInFC: "",
        customerName: "",
        customerPhone: "",
        isWalkIn: true,
        paymentMethod: form.paymentMethod,
        currencyMode: "usd",
        priceSource: "USD",
      });
      setCart([]);
      setPane("entry");
      setSearchTerm("");
      // Fresh stock: an article that just reached 0 leaves the list at once.
      fetchSellableProducts().then(setProducts).catch((reloadError) => {
        console.warn("Could not refresh products after sale:", reloadError);
      });

      setMessage(t("newSale.success"));
      void printSale(sale, loadPrintPreferences().saleDocuments);
    } catch (e: any) {
      setError(e?.message || t("newSale.failed"));
      // A refusal for stock or availability means the list is stale.
      fetchSellableProducts().then(setProducts).catch(() => undefined);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const formatCurrency = (amount: number) => formatUSD(amount);
  const formatFc = (amount: number) => formatFC(amount);

  // Check if the product can be added to cart (comprehensive validation)
  const canAddToCart =
    product &&
    quantity > 0 &&
    currentPrice !== null &&
    checkStockAfterAdd(product._id, quantity);

  // Quantity, price, Enter: the article is in the cart.
  const addOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || !canAddToCart) return;
    event.preventDefault();
    handleAddToCart();
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const saleFcTotal = getSaleFcTotal(cartTotal, cart, exchangeRate?.rate);
  const hasFcEntries = cartOriginalTotals.FC > 0;
  const visibleResults = showSearchResults ? filteredProducts : [];
  const checkoutHint = cart.length === 0
    ? t("newSale.hintAddItem")
    : !isFormValid
    ? t(form.isWalkIn ? "newSale.hintWalkIn" : "newSale.hintCustomer")
    : null;

  const priceFormat = (item: CartItem) => item.enteredCurrency === "FC"
    ? { main: formatFc(item.enteredPrice), alt: `≈ ${formatCurrency(item.priceUSD)}` }
    : { main: formatCurrency(item.enteredPrice), alt: item.priceFC !== undefined ? `≈ ${formatFc(item.priceFC)}` : "" };
  const lineFormat = (item: CartItem) => item.enteredCurrency === "FC"
    ? { main: formatFc(item.enteredPrice * item.quantity), alt: `≈ ${formatCurrency(item.total)}` }
    : { main: formatCurrency(item.enteredPrice * item.quantity), alt: item.priceFC !== undefined ? `≈ ${formatFc(item.priceFC * item.quantity)}` : "" };

  const submitButton = (className: string) => (
    <button
      type="button"
      onClick={handleSale}
      disabled={!isFormValid || submitting}
      className={`btn btn-success btn-lg ${className}`}
      aria-describedby={checkoutHint ? "pos-checkout-hint" : undefined}
    >
      {submitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
      {submitting ? t("common.saving") : t("newSale.submit")}
    </button>
  );

  return (
    <div className="page page-wide pos-page">
      <PageHeader
        eyebrow={t("nav.sections.cash")}
        icon={<ShoppingCart aria-hidden="true" />}
        title={t("newSale.title")}
        description={t("newSale.subtitle")}
        actions={<><StockTransferButton onStockChanged={() => void refreshProducts()} /><ExchangeRateChip loading={loadingRate} rate={exchangeRate} /></>}
      />

      {!canSell && <div className="alert alert-info" role="note"><Lock aria-hidden="true" /><span>{t("newSale.noSell")}</span></div>}

      {(message || error) && (
        <div ref={feedbackRef} className="grid gap-2 mb-4" style={{ scrollMarginTop: "1rem", scrollMarginBottom: "6rem" }}>
          {message && (
            <div className="alert alert-success" role="status"><CheckCircle2 aria-hidden="true" /><span>{message}</span></div>
          )}
          {error && (
            <div className="alert alert-danger" role="alert"><AlertTriangle aria-hidden="true" /><span>{error}</span></div>
          )}
          {message && recordedSale && (
            <div className="grid gap-2">
              <PrintStatus state={printState} />
              <SalePrintButtons disabled={printBusy} onPrint={(selection) => void printSale(recordedSale, selection)} />
              <div><button type="button" className="btn btn-secondary btn-sm" disabled={pdf.busy} onClick={() => void sendSalePDF(recordedSale)}><Send aria-hidden="true" />{t("receiptPdf.send")}</button></div>
            </div>
          )}
        </div>
      )}

      {canSell && (
        <div className="segmented pos-panes" role="group" aria-label={t("newSale.panes.label")}>
          <button type="button" aria-controls="pos-pane-entry" aria-pressed={pane === "entry"} onClick={() => setPane("entry")}>
            <UserRound aria-hidden="true" />{t("newSale.panes.entry")}
          </button>
          <button type="button" aria-controls="pos-pane-cart" aria-pressed={pane === "cart"} onClick={() => setPane("cart")}>
            <ShoppingCart aria-hidden="true" />{t("newSale.panes.cart", { count: cartCount })}
          </button>
        </div>
      )}

      {canSell && <div className="pos-grid" data-pane={pane}>
        <div className="pos-main" id="pos-pane-entry">
        {/* 1 — Customer */}
        <section className="card pos-area-customer" aria-labelledby="pos-customer-title">
          <div className="card-header">
            <h2 id="pos-customer-title" className="section-title"><span className="pos-step" aria-hidden="true">1</span>{t("newSale.customer")}</h2>
            <div className="segmented" role="group" aria-label={t("newSale.customerType")}>
              <button type="button" aria-pressed={form.isWalkIn} onClick={() => setCustomerType(true)}>
                <UserRound aria-hidden="true" />{t("newSale.walkIn")}
              </button>
              <button type="button" aria-pressed={!form.isWalkIn} onClick={() => setCustomerType(false)}>
                <IdCard aria-hidden="true" />{t("newSale.registered")}
              </button>
            </div>
          </div>
          <div className="card-body grid gap-3">
            {form.isWalkIn ? (
              <div className="field">
                <label htmlFor="pos-walkin-name" className="field-label">
                  {t("newSale.customerName")} <span className="req" aria-hidden="true">*</span>
                </label>
                <input
                  id="pos-walkin-name"
                  type="text"
                  name="customerName"
                  value={form.customerName}
                  onChange={handleChange}
                  placeholder={t("sortie.recipientNamePlaceholder")}
                  autoComplete="off"
                  maxLength={80}
                  className="input"
                  required
                  aria-describedby="pos-walkin-hint"
                />
                <p id="pos-walkin-hint" className="field-hint">
                  {t("newSale.walkInHint")}
                </p>
              </div>
            ) : (
              <div className="pos-pair">
                <div className="field">
                  <label htmlFor="pos-customer-name" className="field-label">
                    {t("newSale.customerName")} <span className="req" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="pos-customer-name"
                    type="text"
                    name="customerName"
                    value={form.customerName}
                    onChange={handleChange}
                    placeholder={t("sortie.recipientNamePlaceholder")}
                    autoComplete="off"
                    className="input"
                    required
                    aria-required="true"
                  />
                </div>
                <div className="field">
                  <label htmlFor="pos-customer-phone" className="field-label">
                    {t("entryHistory.phone")} <span className="req" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="pos-customer-phone"
                    type="tel"
                    inputMode="tel"
                    name="customerPhone"
                    value={form.customerPhone}
                    onChange={handleChange}
                    placeholder="+243 …"
                    autoComplete="off"
                    className="input"
                    required
                    aria-required="true"
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 2 — Articles */}
        <section className="card pos-area-products" aria-labelledby="pos-products-title">
          <div className="card-header">
            <h2 id="pos-products-title" className="section-title"><span className="pos-step" aria-hidden="true">2</span>{t("newSale.addItem")}</h2>
            {loadingProducts && <span className="badge"><Loader2 className="animate-spin" aria-hidden="true" />{t("newSale.loading")}</span>}
          </div>
          <div className="card-body grid gap-4">
            <div className="field relative" ref={searchRef}>
              <label htmlFor="pos-search" className="field-label">{t("newSale.item")}</label>
              <div className="input-group">
                <Search aria-hidden="true" />
                <input
                  id="pos-search"
                  type="search"
                  role="combobox"
                  aria-expanded={visibleResults.length > 0}
                  aria-controls="pos-search-results"
                  aria-autocomplete="list"
                  aria-activedescendant={activeResult >= 0 ? `pos-result-${activeResult}` : undefined}
                  value={searchTerm}
                  onChange={handleSearchChange}
                  onFocus={() => setShowSearchResults(true)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={loadingProducts ? t("newSale.loadingItems") : t("newSale.searchPlaceholder")}
                  autoComplete="off"
                  className="input"
                  disabled={loadingProducts || products.length === 0}
                />
              </div>

              {visibleResults.length > 0 && (
                <div id="pos-search-results" role="listbox" aria-label={t("newSale.results")} className="pos-results">
                  {visibleResults.map((result, index) => {
                    const stock = renderStockInfo(result);
                    return (
                      <button
                        type="button"
                        role="option"
                        id={`pos-result-${index}`}
                        aria-selected={index === activeResult}
                        key={result._id}
                        className="pos-result"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => handleProductSelect(result)}
                      >
                        <span className="min-w-0">
                          <strong className="truncate">{result.name}</strong>
                          {result.sku && <small>{t("newSale.ref", { sku: result.sku })}</small>}
                        </span>
                        <span className={`badge badge-${stock.tone} num`}>{stock.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {showSearchResults && searchTerm && filteredProducts.length === 0 && (
                <div className="pos-results" role="status">
                  <p className="px-3 py-4 text-center text-sm text-gray-500">{t("newSale.noMatch", { term: searchTerm })}</p>
                </div>
              )}
            </div>

            {!loadingProducts && products.length === 0 && (
              <div className="alert alert-warning"><PackageX aria-hidden="true" /><span>{t("newSale.noProducts")}</span></div>
            )}

            {product && (
              <div className="pos-selected">
                <Package className="w-5 h-5 text-blue-600 shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1 grid gap-1 justify-items-start">
                  <strong className="text-sm font-semibold text-gray-900 truncate max-w-full">{product.name}</strong>
                  {renderAvailableStockMessage(product, quantity)}
                </div>
              </div>
            )}

            <div className="pos-pair is-numbers">
              <div className="field">
                <label htmlFor="pos-quantity" className="field-label">{t("newSale.quantity")}</label>
                <input
                  id="pos-quantity"
                  type="number"
                  inputMode="numeric"
                  name="quantity"
                  value={form.quantity}
                  onChange={handleChange}
                  onKeyDown={addOnEnter}
                  placeholder="0"
                  className="input num"
                  min={1}
                />
              </div>

              <div className="field">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="pos-price" className="field-label">
                    {t("newSale.unitPrice")} <span className="sr-only">{t("newSale.inCurrency", { currency: form.currencyMode === "usd" ? "USD" : "FC" })}</span>
                  </label>
                  <div className="segmented pos-currency" role="group" aria-label={t("newSale.priceCurrency")}>
                    <button type="button" aria-pressed={form.currencyMode === "usd"} onClick={() => form.currencyMode !== "usd" && toggleCurrencyMode()}>USD</button>
                    <button type="button" aria-pressed={form.currencyMode === "fc"} onClick={() => form.currencyMode !== "fc" && toggleCurrencyMode()}>FC</button>
                  </div>
                </div>
                {form.currencyMode === "usd" ? (
                  <input
                    id="pos-price"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    name="unitPrice"
                    value={form.unitPrice}
                    onChange={(e) => canEditPrice && handleUsdPriceChange(e.target.value)}
                    readOnly={!canEditPrice}
                    onKeyDown={addOnEnter}
                    placeholder={product?.price ? t("newSale.example", { value: product.price }) : t("newSale.priceUsd")}
                    className="input num"
                    min={0.01}
                    aria-describedby="pos-price-hint"
                  />
                ) : (
                  <input
                    id="pos-price"
                    type="number"
                    inputMode="numeric"
                    name="priceInFC"
                    value={form.priceInFC}
                    onChange={(e) => canEditPrice && handleFcPriceChange(e.target.value)}
                    readOnly={!canEditPrice}
                    onKeyDown={addOnEnter}
                    placeholder={t("newSale.priceFc")}
                    className="input num"
                    min={1}
                    aria-describedby="pos-price-hint"
                  />
                )}
                <p id="pos-price-hint" className="field-hint num flex flex-wrap gap-x-3 gap-y-1">
                  {!canEditPrice && <span className="inline-flex items-center gap-1 text-amber-700"><Lock className="w-3 h-3" aria-hidden="true" />{t("newSale.priceLocked")}</span>}
                  {form.unitPrice && form.currencyMode === "usd" && exchangeRate && (
                    <>≈ {formatFc(parseFloat(form.unitPrice) * exchangeRate.rate)}</>
                  )}
                  {form.priceInFC && form.currencyMode === "fc" && exchangeRate && (
                    <>≈ {formatCurrency(parseFloat(form.priceInFC) / exchangeRate.rate)}</>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleAddToCart}
              disabled={!canAddToCart}
              className="btn btn-primary btn-lg pos-add"
            >
              <Plus aria-hidden="true" />
              {t("newSale.addToCart")}
            </button>
          </div>
        </section>

        </div>

        <div className="pos-side" id="pos-pane-cart">
        {/* 3 — Cart */}
        <section className="card pos-area-cart" aria-labelledby="pos-cart-title">
          <div className="card-header">
            <h2 id="pos-cart-title" className="section-title"><span className="pos-step" aria-hidden="true">3</span>{t("newSale.cart")}</h2>
            <span className="badge num" aria-live="polite">{t("newSale.pieces", { count: cartCount })}</span>
          </div>
          <div className="card-body">
            {cart.length === 0 ? (
              <EmptyState title={t("newSale.cartEmpty")} icon={<ShoppingCart aria-hidden="true" />}>
                {t("newSale.cartEmptyHint")}
              </EmptyState>
            ) : (
              <ul className="pos-cart-list" aria-label={t("newSale.cartItems")}>
                {cart.map((item, index) => {
                  const unit = priceFormat(item);
                  const line = lineFormat(item);
                  return (
                    <li key={index} className="pos-cart-item">
                      <div className="min-w-0">
                        <h3>{item.name}</h3>
                        <div className="line-meta">{unit.main}{unit.alt && <> · {unit.alt}</>} {t("newSale.perPiece")}</div>
                      </div>
                      <div className="line-total">
                        {line.main}
                        {line.alt && <div className="line-meta font-normal">{line.alt}</div>}
                      </div>
                      <div className="pos-qty" role="group" aria-label={t("newSale.qtyOf", { name: item.name })}>
                        <button type="button" onClick={() => changeCartQuantity(index, -1)} disabled={item.quantity <= 1} aria-label={t("newSale.removeOne", { name: item.name })}>
                          <Minus aria-hidden="true" />
                        </button>
                        <output aria-live="polite">{item.quantity}</output>
                        <button type="button" onClick={() => changeCartQuantity(index, 1)} aria-label={t("newSale.addOne", { name: item.name })}>
                          <Plus aria-hidden="true" />
                        </button>
                      </div>
                      <button type="button" onClick={() => removeFromCart(index)} className="btn btn-ghost btn-sm justify-self-end text-red-700" aria-label={t("newSale.removeItem", { name: item.name })}>
                        <Trash2 aria-hidden="true" />{t("newSale.remove")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* 4 — Payment & validation */}
        <section className="card pos-area-payment" aria-labelledby="pos-payment-title">
          <div className="card-header">
            <h2 id="pos-payment-title" className="section-title"><span className="pos-step" aria-hidden="true">4</span>{t("newSale.checkout")}</h2>
          </div>
          <div className="card-body grid gap-4">
            <div className="field">
              <label htmlFor="pos-payment-method" className="field-label">{t("sortie.paymentMethod")}</label>
              <select
                id="pos-payment-method"
                name="paymentMethod"
                value={form.paymentMethod}
                onChange={handleChange}
                className="input"
                required
              >
                <option value="cash">{t("newSale.pay.cash")}</option>
                <option value="mpesa">{t("newSale.pay.mpesa")}</option>
                <option value="bank">{t("newSale.pay.bank")}</option>
                <option value="card">{t("newSale.pay.card")}</option>
                <option value="other">{t("newSale.pay.other")}</option>
              </select>
            </div>

            <div className="pos-total" aria-live="polite">
              {hasFcEntries && cartOriginalTotals.USD > 0 && (
                <div className="pos-total-row"><span>{t("newSale.enteredUsd")}</span><span>{formatCurrency(cartOriginalTotals.USD)}</span></div>
              )}
              {hasFcEntries && (
                <div className="pos-total-row"><span>{t("newSale.enteredFc")}</span><span>{formatFc(cartOriginalTotals.FC)}</span></div>
              )}
              <div className="pos-total-row is-grand"><span>{hasFcEntries ? t("newSale.totalReceived") : t("common.total")}</span><strong>{formatCurrency(cartTotal)}</strong></div>
              {saleFcTotal !== undefined && cart.length > 0 && (
                <div className="pos-total-row"><span>{t("newSale.equivalent")}</span><span>≈ {formatFc(saleFcTotal)}</span></div>
              )}
            </div>

            <div className="pos-submit-inline grid">
              {submitButton("btn-block")}
            </div>
            {checkoutHint && <p id="pos-checkout-hint" className="field-hint text-center">{checkoutHint}</p>}
          </div>
        </section>

        </div>

        {/* Phones & tablets: total and validation always within reach. */}
        <div className="pos-checkout-bar">
          <div className="summary">
            <small className="truncate">{t("newSale.pieces", { count: cartCount })} · {form.customerName.trim() || t("newSale.customerName")}</small>
            <strong>{formatCurrency(cartTotal)}</strong>
          </div>
          {/* One button at the bottom: add the chosen article, then see the cart. */}
          {pane === "entry"
            ? product
              ? <button type="button" className="btn btn-primary btn-lg" disabled={!canAddToCart} onClick={handleAddToCart}><Plus aria-hidden="true" />{t("newSale.panes.add")}</button>
              : <button type="button" className="btn btn-primary btn-lg" disabled={cart.length === 0} onClick={() => setPane("cart")}><ShoppingCart aria-hidden="true" />{t("newSale.panes.next")}</button>
            : submitButton("")}
        </div>
      </div>}
    </div>
  );
}
