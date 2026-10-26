import { describe, expect, it } from "vitest";
import type { AdminContact } from "../../../shared/schemas/admin-shop-content";
import { contactSaveSchema } from "../../../shared/schemas/admin-shop-content";
import { bodyFromForm, emptyLink, errorMessageOf, fieldId, formFromContact, formSignature, ruleOf } from "../../../shared/utils/shop-contact-form";

const contact = (overrides: Partial<AdminContact> = {}): AdminContact => ({
  email: null,
  phone: null,
  hoursFa: null,
  hoursEn: null,
  addressFa: null,
  addressEn: null,
  mapsUrl: null,
  messagingLinks: [],
  socialLinks: [],
  updatedAt: "2026-10-26T10:00:00.000Z",
  updatedByName: null,
  configured: false,
  ...overrides,
});

describe("contact form model", () => {
  it("turns nulls into empty strings and keeps the saved link order", () => {
    const form = formFromContact(contact({ email: "a@b.co", socialLinks: [{ platform: "X", url: "https://x.example" }, { platform: "Y", url: "https://y.example" }] }));
    expect([form.email, form.phone, form.hoursFa, form.mapsUrl]).toEqual(["a@b.co", "", "", ""]);
    expect(form.socialLinks.map((row) => row.platform)).toEqual(["X", "Y"]);
    expect(new Set(form.socialLinks.map((row) => row.key)).size).toBe(2);
  });

  it("is unchanged until something typed differs, and the row keys do not count", () => {
    const loaded = contact({ socialLinks: [{ platform: "X", url: "https://x.example" }] });
    const base = formSignature(formFromContact(loaded));
    expect(formSignature(formFromContact(loaded))).toBe(base);
    const edited = formFromContact(loaded);
    edited.email = "a@b.co";
    expect(formSignature(edited)).not.toBe(base);
    edited.email = "";
    expect(formSignature(edited)).toBe(base);
    const reordered = formFromContact(contact({ socialLinks: [{ platform: "Y", url: "https://y.example" }, { platform: "X", url: "https://x.example" }] }));
    expect(formSignature(reordered)).not.toBe(formSignature(formFromContact(contact({ socialLinks: [{ platform: "X", url: "https://x.example" }, { platform: "Y", url: "https://y.example" }] }))));
  });

  it("builds a body the shared schema accepts, blanks becoming null", () => {
    const form = formFromContact(contact());
    const parsed = contactSaveSchema.safeParse(bodyFromForm(form, "2026-10-26T10:00:00.000Z"));
    expect(parsed.success && parsed.data).toMatchObject({ email: null, phone: null, mapsUrl: null, messagingLinks: [], socialLinks: [] });
  });

  it("flags an empty new row as required on both of its fields", () => {
    const form = formFromContact(contact());
    form.socialLinks.push(emptyLink());
    const parsed = contactSaveSchema.safeParse(bodyFromForm(form, "2026-10-26T10:00:00.000Z"));
    expect(parsed.success).toBe(false);
    expect(!parsed.success && parsed.error.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`)).toEqual(["socialLinks.0.platform:required", "socialLinks.0.url:required"]);
  });
});

describe("error messages", () => {
  it("reads the rule of a field, a row's field and a list", () => {
    expect(ruleOf("email")).toEqual({ kind: "email", max: 120 });
    expect(ruleOf("hoursEn")).toEqual({ kind: "text", max: 300 });
    expect(ruleOf("socialLinks.2.url")).toEqual({ kind: "url", max: 500 });
    expect(ruleOf("messagingLinks.0.platform")).toEqual({ kind: "text", max: 40 });
    expect(ruleOf("socialLinks")).toEqual({ kind: "text", max: 8 });
  });

  it("maps each code to a message key with its limit", () => {
    expect(errorMessageOf("email", "invalid")).toEqual({ key: "invalid.email", values: { max: 120 } });
    expect(errorMessageOf("phone", "too_short")).toEqual({ key: "tooShort", values: { max: 25, min: 5 } });
    expect(errorMessageOf("socialLinks", "too_many")).toEqual({ key: "tooMany", values: { max: 8 } });
    expect(errorMessageOf("socialLinks.1.platform", "duplicate").key).toBe("duplicate");
    expect(errorMessageOf("mapsUrl", "invalid").key).toBe("invalid.url");
    expect(errorMessageOf("email", "something_else").key).toBe("unknown");
  });

  it("names the control of an error path", () => {
    expect(fieldId("socialLinks.1.platform")).toBe("contact-socialLinks-1-platform");
    expect(fieldId("email")).toBe("contact-email");
  });
});
