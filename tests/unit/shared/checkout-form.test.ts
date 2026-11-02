import { describe, expect, it } from "vitest";
import { buildQuoteRequest, initialAddressId, type CheckoutFormState } from "~~/shared/utils/checkout-form";
import type { CartLine } from "~~/shared/utils/cart";

const line = (id: string, sizeMl: number, quantity: number, unitPriceToman: number): CartLine => ({
  perfumeId: id,
  slug: "s",
  name: { fa: "ع", en: "A" },
  image: { url: "https://m/x.webp", alt: { fa: "ع", en: "a" }, width: 1, height: 1 },
  sizeMl,
  unitPriceToman,
  quantity,
});
const form = (overrides: Partial<CheckoutFormState> = {}): CheckoutFormState => ({
  givenName: " Sara ",
  familyName: "Rad",
  telephone: "",
  sendToOther: false,
  recipient: { givenName: "Mina", familyName: "Ahmadi", phone: "0935 111 2233" },
  addressId: "addr-1",
  giftWrap: false,
  discountCode: null,
  ...overrides,
});

describe("buildQuoteRequest", () => {
  it("sends the cart's lines with the last price seen, and nothing else about money", () => {
    const request = buildQuoteRequest(form(), [line("p1", 50, 2, 400_000), line("p2", 30, 1, 120_000)], "en");
    expect(request.lines).toEqual([
      { perfumeId: "p1", sizeMl: 50, quantity: 2, lastSeenPriceToman: 400_000 },
      { perfumeId: "p2", sizeMl: 30, quantity: 1, lastSeenPriceToman: 120_000 },
    ]);
    expect(Object.keys(request).sort()).toEqual(["addressId", "discountCode", "familyName", "giftWrap", "givenName", "lines", "locale", "recipient", "telephone"]);
  });
  it("sends the purchaser's names as typed, an empty telephone as null, and the locale", () => {
    expect(buildQuoteRequest(form(), [], "fa")).toMatchObject({ givenName: " Sara ", familyName: "Rad", telephone: null, locale: "fa" });
    expect(buildQuoteRequest(form({ telephone: " 021 1234 5678 " }), [], "en").telephone).toBe("021 1234 5678");
  });
  it("sends a recipient only while 'Send to another person' is checked", () => {
    expect(buildQuoteRequest(form(), [], "en").recipient).toBeNull();
    expect(buildQuoteRequest(form({ sendToOther: true }), [], "en").recipient).toEqual({ givenName: "Mina", familyName: "Ahmadi", phone: "0935 111 2233" });
  });
  it("sends the discount code trimmed, or null when blank, and the gift-wrap choice", () => {
    expect(buildQuoteRequest(form({ discountCode: "  HOUSE10 " }), [], "en").discountCode).toBe("HOUSE10");
    expect(buildQuoteRequest(form({ discountCode: "   " }), [], "en").discountCode).toBeNull();
    expect(buildQuoteRequest(form({ giftWrap: true }), [], "en").giftWrap).toBe(true);
  });
});

describe("initialAddressId", () => {
  it("preselects the default address", () => {
    expect(initialAddressId([{ id: "a", isDefault: false }, { id: "b", isDefault: true }])).toBe("b");
  });
  it("selects a single address, and nothing when several have no default", () => {
    expect(initialAddressId([{ id: "a", isDefault: false }])).toBe("a");
    expect(initialAddressId([{ id: "a", isDefault: false }, { id: "b", isDefault: false }])).toBeNull();
    expect(initialAddressId([])).toBeNull();
  });
});
