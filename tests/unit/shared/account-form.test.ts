// @vitest-environment node
import { describe, expect, it } from "vitest";
import { canSave, fieldErrorsFromServer, validateNames } from "~~/shared/utils/account-form";

const saved = { givenName: "Sara", familyName: "Ahmadi" };
const unset = { givenName: null, familyName: null };

describe("validateNames", () => {
  it("returns the cleaned names when both are valid", () => {
    expect(validateNames({ givenName: "  Sara ", familyName: "Ahmadi   Nia" })).toEqual({ ok: true, values: { givenName: "Sara", familyName: "Ahmadi Nia" }, errors: {} });
  });

  it("names each failing field with its error key", () => {
    expect(validateNames({ givenName: "   ", familyName: "a".repeat(51) })).toEqual({ ok: false, errors: { givenName: "required", familyName: "too_long" } });
    expect(validateNames({ givenName: "Sa\u0000ra", familyName: "" })).toEqual({ ok: false, errors: { givenName: "control_characters", familyName: "required" } });
  });
});

describe("canSave", () => {
  it("is false for an unset account until both names are filled", () => {
    expect(canSave({ givenName: "", familyName: "" }, unset)).toBe(false);
    expect(canSave({ givenName: "Sara", familyName: "" }, unset)).toBe(false);
    expect(canSave({ givenName: "Sara", familyName: "Ahmadi" }, unset)).toBe(true);
  });

  it("is false while the values equal what is saved, also after cleaning", () => {
    expect(canSave({ givenName: "Sara", familyName: "Ahmadi" }, saved)).toBe(false);
    expect(canSave({ givenName: "  Sara ", familyName: "Ahmadi  " }, saved)).toBe(false);
  });

  it("is true once a valid value differs from what is saved", () => {
    expect(canSave({ givenName: "Sarah", familyName: "Ahmadi" }, saved)).toBe(true);
    expect(canSave({ givenName: "Sara", familyName: "Ahmadi Nia" }, saved)).toBe(true);
  });

  it("is false when a changed value is invalid", () => {
    expect(canSave({ givenName: "", familyName: "Ahmadi" }, saved)).toBe(false);
    expect(canSave({ givenName: "Sara", familyName: "x".repeat(51) }, saved)).toBe(false);
  });
});

describe("fieldErrorsFromServer", () => {
  it("keeps the first key per name field and ignores everything else", () => {
    expect(fieldErrorsFromServer({ givenName: ["required", "too_long"], familyName: ["too_long"], body: ["Unrecognized key(s)"] })).toEqual({ givenName: "required", familyName: "too_long" });
  });

  it("is empty for no field errors", () => {
    expect(fieldErrorsFromServer(undefined)).toEqual({});
    expect(fieldErrorsFromServer({})).toEqual({});
  });

  it("drops an unknown message key so the form falls back to its generic error", () => {
    expect(fieldErrorsFromServer({ givenName: ["something odd"] })).toEqual({});
  });
});
