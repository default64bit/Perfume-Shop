import { describe, expect, it } from "vitest";
import { iban97Valid, luhnValid, parseRefundDestination } from "../../../shared/utils/refund-destination";

// R5: a Luhn-checked card, a mod-97 IBAN with and without `IR`, Persian digits, and a holder name of 2 to 100 characters.
const IBAN = "IR062960000000100324200001"; // the well-known Iranian sample: mod-97 valid

describe("check digits", () => {
  it("knows valid and invalid Luhn numbers", () => {
    expect(luhnValid("4539578763621486")).toBe(true);
    expect(luhnValid("4539578763621487")).toBe(false);
  });
  it("knows a valid and a broken IBAN", () => {
    expect(iban97Valid(IBAN)).toBe(true);
    expect(iban97Valid("IR062960000000100324200002")).toBe(false);
  });
});

describe("parseRefundDestination (R5)", () => {
  const holder = "Sara Rad";
  it("accepts a card in any digit script with spaces and dashes, and returns plain digits", () => {
    const valid = "4539578763621486";
    expect(parseRefundDestination({ kind: "card", value: valid, holderName: holder })).toEqual({ ok: true, kind: "card", value: valid, holderName: holder });
    expect(parseRefundDestination({ kind: "card", value: "4539 5787-6362 1486", holderName: holder })).toMatchObject({ ok: true, value: valid });
    expect(parseRefundDestination({ kind: "card", value: "۴۵۳۹۵۷۸۷۶۳۶۲۱۴۸۶", holderName: holder })).toMatchObject({ ok: true, value: valid });
  });
  it("refuses a card that is not 16 digits or fails Luhn", () => {
    for (const value of ["4539578763621487", "453957876362148", "45395787636214860", "abcd", ""]) {
      expect(parseRefundDestination({ kind: "card", value, holderName: holder })).toMatchObject({ ok: false, errors: { value: value === "" ? "required" : "invalid_card" } });
    }
  });
  it("accepts an IBAN with or without IR, in lower case, with spaces and Persian digits", () => {
    expect(parseRefundDestination({ kind: "iban", value: IBAN, holderName: holder })).toEqual({ ok: true, kind: "iban", value: IBAN, holderName: holder });
    expect(parseRefundDestination({ kind: "iban", value: IBAN.slice(2), holderName: holder })).toMatchObject({ ok: true, value: IBAN });
    expect(parseRefundDestination({ kind: "iban", value: "ir06 2960 0000 0010 0324 2000 01", holderName: holder })).toMatchObject({ ok: true, value: IBAN });
    expect(parseRefundDestination({ kind: "iban", value: "۰۶۲۹۶۰۰۰۰۰۰۰۱۰۰۳۲۴۲۰۰۰۰۱", holderName: holder })).toMatchObject({ ok: true, value: IBAN });
  });
  it("refuses an IBAN whose mod-97 fails, of the wrong length or country, and stores nothing", () => {
    for (const value of ["IR062960000000100324200002", "IR06296000000010032420000", "GB062960000000100324200001", "IR06296000000010032420000X"]) {
      expect(parseRefundDestination({ kind: "iban", value, holderName: holder })).toEqual({ ok: false, errors: { value: "invalid_iban" } });
    }
  });
  it("needs a holder name of 2 to 100 characters, trimmed and collapsed", () => {
    expect(parseRefundDestination({ kind: "iban", value: IBAN, holderName: "  Sara   Rad " })).toMatchObject({ ok: true, holderName: "Sara Rad" });
    expect(parseRefundDestination({ kind: "iban", value: IBAN, holderName: "A" })).toMatchObject({ ok: false, errors: { holderName: "holder_too_short" } });
    expect(parseRefundDestination({ kind: "iban", value: IBAN, holderName: "  " })).toMatchObject({ ok: false, errors: { holderName: "required" } });
    expect(parseRefundDestination({ kind: "iban", value: IBAN, holderName: "x".repeat(101) })).toMatchObject({ ok: false, errors: { holderName: "holder_too_long" } });
    expect(parseRefundDestination({ kind: "iban", value: IBAN, holderName: "x".repeat(100) })).toMatchObject({ ok: true });
    expect(parseRefundDestination({ kind: "iban", value: IBAN, holderName: "Sara\u0007" })).toMatchObject({ ok: false, errors: { holderName: "control_characters" } });
  });
  it("refuses an unknown kind and never collects CVV, PIN or expiry", () => {
    expect(parseRefundDestination({ kind: "cvv", value: "123", holderName: "Sara Rad" })).toMatchObject({ ok: false, errors: { kind: "invalid_kind" } });
  });
});
