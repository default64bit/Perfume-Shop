// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AddressResponse } from "~~/shared/schemas/address";
import { addressErrorsFromServer, emptyAddressForm, formFromAddress, validateAddressForm, type AddressFormValues } from "~~/shared/utils/address-form";

const valid: AddressFormValues = { label: "Home", province: "tehran", city: "Tehran", postalCode: "1234567890", addressText: "Valiasr St, No. 12", recipientPhone: "0912 111 2233" };
const saved: AddressResponse = { id: "a", label: null, province: "tehran", city: "ونک", postalCode: "1234567890", addressText: "خیابان ولیعصر", recipientPhone: "+989121112233", isDefault: true, createdAt: "2026-01-01T00:00:00.000Z" };

describe("validateAddressForm", () => {
  it("returns the cleaned input the API takes", () => {
    expect(validateAddressForm({ ...valid, province: "  tehran ", postalCode: "۱۲۳۴۵ ۶۷۸۹۰", recipientPhone: "۰۹۱۲ ۱۱۱ ۲۲۳۳" })).toEqual({
      ok: true,
      input: { label: "Home", province: "tehran", city: "Tehran", postalCode: "1234567890", addressText: "Valiasr St, No. 12", recipientPhone: "+989121112233" },
    });
  });

  it("treats a blank label as none", () => {
    const result = validateAddressForm({ ...valid, label: "  " });
    expect(result.ok && result.input.label).toBeNull();
  });

  it("names every failing field with the API's error key", () => {
    expect(
      validateAddressForm({ label: "l".repeat(31), province: "", city: "c".repeat(61), postalCode: "123", addressText: "t".repeat(301), recipientPhone: "02112345678" }),
    ).toEqual({ ok: false, errors: { label: "too_long", province: "required", city: "too_long", postalCode: "invalid_postal_code", addressText: "too_long", recipientPhone: "invalid_phone" } });
  });

  it("flags a control character and an empty required form", () => {
    expect(validateAddressForm({ ...valid, city: "Te\u0000hran" })).toEqual({ ok: false, errors: { city: "control_characters" } });
    const empty = validateAddressForm(emptyAddressForm());
    expect(empty.ok).toBe(false);
    expect(Object.keys(empty.ok ? {} : empty.errors).sort()).toEqual(["addressText", "city", "postalCode", "province", "recipientPhone"]);
  });
});

describe("formFromAddress", () => {
  it("prefills an edit with the saved values, the phone in local form and digits in the locale's script", () => {
    expect(formFromAddress(saved, "en")).toEqual({ label: "", province: "tehran", city: "ونک", postalCode: "1234567890", addressText: "خیابان ولیعصر", recipientPhone: "0912 111 2233" });
    expect(formFromAddress({ ...saved, label: "Home" }, "fa")).toMatchObject({ label: "Home", postalCode: "۱۲۳۴۵۶۷۸۹۰", recipientPhone: "۰۹۱۲ ۱۱۱ ۲۲۳۳" });
  });

  it("round-trips: an unedited prefilled form validates to the saved values", () => {
    for (const digits of ["en", "fa"] as const) {
      const result = validateAddressForm(formFromAddress(saved, digits));
      expect(result.ok && result.input).toEqual({ label: null, province: "tehran", city: "ونک", postalCode: "1234567890", addressText: "خیابان ولیعصر", recipientPhone: "+989121112233" });
    }
  });
});

describe("addressErrorsFromServer", () => {
  it("keeps the first known key per field and drops the rest", () => {
    expect(addressErrorsFromServer({ postalCode: ["invalid_postal_code"], recipientPhone: ["invalid_phone", "x"], city: ["???"], body: ["Unrecognized key"] })).toEqual({ postalCode: "invalid_postal_code", recipientPhone: "invalid_phone" });
    expect(addressErrorsFromServer(undefined)).toEqual({});
  });
});
