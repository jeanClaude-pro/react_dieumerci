import { useEffect, useState } from "react";
import { request } from "../lib/request";
import type { ShopIdentity } from "./receiptParts";

/** What the administrator publishes for the receipts ("Reçus" module). */
export type PublishedShop = ShopIdentity & { receiptFooter: string };

export const DEFAULT_SHOP: PublishedShop = {
  shopName: "ETS. DIEU MERCI",
  shopAddress: "Av Manono Coin Munama N°39, C. Kenya, Lubumbashi",
  shopNumber: "+243 977 771 421 / +243 853 549 102",
  shopRegistration: "RCCM: 14-A-017885",
  // Empty = the printed footer uses the translated default.
  receiptFooter: "",
};

/** A line the administrator emptied stays empty; only the name is always there. */
export function readShop(data: Partial<PublishedShop>): PublishedShop {
  const text = (key: "shopAddress" | "shopNumber" | "shopRegistration" | "receiptFooter") => (typeof data[key] === "string" ? data[key] : DEFAULT_SHOP[key]) ?? "";
  return {
    shopName: data.shopName || DEFAULT_SHOP.shopName,
    shopAddress: text("shopAddress"),
    shopNumber: text("shopNumber"),
    shopRegistration: text("shopRegistration"),
    receiptFooter: text("receiptFooter"),
    festive: data.festive ?? null,
  };
}

/** Published settings; the known header when they cannot be read. */
export async function loadShop(): Promise<PublishedShop> {
  try {
    const { data } = await request<Partial<PublishedShop>>("GET", "/settings/receipt");
    return readShop(data);
  } catch {
    return DEFAULT_SHOP;
  }
}

/** For a page that prints: read when it opens, and when the user comes back to it. */
export function useShop(): PublishedShop {
  const [shop, setShop] = useState(DEFAULT_SHOP);
  useEffect(() => {
    let active = true;
    const load = () => {
      if (document.visibilityState !== "hidden") void loadShop().then((next) => { if (active && next !== DEFAULT_SHOP) setShop(next); });
    };
    load();
    document.addEventListener("visibilitychange", load);
    return () => { active = false; document.removeEventListener("visibilitychange", load); };
  }, []);
  return shop;
}
