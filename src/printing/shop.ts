import { request } from "../lib/request";
import type { ShopIdentity } from "./receiptParts";

export const DEFAULT_SHOP: ShopIdentity = {
  shopName: "ETS. DIEU MERCI",
  shopAddress: "Av Manono Coin Munama N°39, C. Kenya, Lubumbashi",
  shopNumber: "+243 977 771 421 / +243 853 549 102",
  shopRegistration: "RCCM: 14-A-017885",
};

/** Header published by the administrator; the known one when it cannot be read. */
export async function loadShop(): Promise<ShopIdentity> {
  try {
    const { data } = await request<Partial<Record<keyof ShopIdentity, string>>>("GET", "/settings/receipt");
    const pick = (key: keyof ShopIdentity) => data[key] || DEFAULT_SHOP[key];
    return { shopName: pick("shopName")!, shopAddress: pick("shopAddress")!, shopNumber: pick("shopNumber")!, shopRegistration: pick("shopRegistration") };
  } catch {
    return DEFAULT_SHOP;
  }
}
