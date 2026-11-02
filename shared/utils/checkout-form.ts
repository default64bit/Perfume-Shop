import type { CheckoutQuoteRequest } from "../schemas/checkout-quote";
import type { CartLine } from "./cart";

/** What the checkout page's inputs hold (raw text, as typed). */
export interface CheckoutFormState {
  givenName: string;
  familyName: string;
  telephone: string;
  sendToOther: boolean;
  recipient: { givenName: string; familyName: string; phone: string };
  addressId: string | null;
  giftWrap: boolean;
  /** The code last sent for evaluation (Apply), or null. */
  discountCode: string | null;
}

/**
 * The quote request for the page's inputs and the browser cart. The cart's last-seen price only marks a
 * changed line; the server prices everything. A recipient is sent only while "Send to another person"
 * is checked.
 */
export function buildQuoteRequest(form: CheckoutFormState, lines: readonly CartLine[], locale: "fa" | "en"): CheckoutQuoteRequest {
  return {
    lines: lines.map((line) => ({ perfumeId: line.perfumeId, sizeMl: line.sizeMl, quantity: line.quantity, lastSeenPriceToman: line.unitPriceToman })),
    addressId: form.addressId,
    givenName: form.givenName,
    familyName: form.familyName,
    telephone: form.telephone.trim() === "" ? null : form.telephone.trim(),
    recipient: form.sendToOther ? { ...form.recipient } : null,
    discountCode: form.discountCode?.trim() ? form.discountCode.trim() : null,
    giftWrap: form.giftWrap,
    locale,
  };
}

/** The default address, else the only one; with several and no default nothing is chosen for the shopper. */
export function initialAddressId(addresses: readonly { id: string; isDefault: boolean }[]): string | null {
  const preselected = addresses.find((address) => address.isDefault) ?? (addresses.length === 1 ? addresses[0] : undefined);
  return preselected?.id ?? null;
}
