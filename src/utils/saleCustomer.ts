export const WALK_IN_LABEL = "Client de passage";

export interface SaleCustomerInput {
  isWalkIn: boolean;
  customerName: string;
  customerPhone: string;
}

export interface SaleCustomerPayload {
  name: string;
  phone: string;
  email: string;
}

/**
 * Customer part of the POST /sales payload.
 * Walk-in: required display name only — never a phone, and the server never
 * creates a Customer record for it. Registered: unchanged (name + phone).
 */
export function buildSaleCustomer(input: SaleCustomerInput): SaleCustomerPayload | undefined {
  if (input.isWalkIn) {
    const name = input.customerName.trim();
    return name ? { name, phone: "", email: "" } : undefined;
  }
  return { name: input.customerName, phone: input.customerPhone, email: "" };
}

/** Name printed on the receipt. Walk-in sales now require an entered name. */
export function receiptCustomerName(input: SaleCustomerInput): string {
  return input.isWalkIn ? input.customerName.trim() : input.customerName;
}

/** Every sale needs a name; only registered customers also need a phone. */
export function isSaleCustomerValid(input: SaleCustomerInput): boolean {
  return input.customerName.trim() !== "" && (input.isWalkIn || input.customerPhone.trim() !== "");
}
