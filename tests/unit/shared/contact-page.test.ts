// @vitest-environment node
import { describe, expect, it } from "vitest";
import { contactAlternates, orderNumberFromQuery, telHref, validateContactFields } from "~~/shared/utils/contact-page";

describe("orderNumberFromQuery", () => {
  it.each([["1000007", "1000007"], [["12", "x"], "12"], ["0", "0"]])("accepts digits: %s", (value, expected) => expect(orderNumberFromQuery(value)).toBe(expected));
  it.each([["abc"], ["10 07"], ["-5"], ["1e3"], [""], ["1".repeat(13)], [undefined], [["x", "12"]], [42]])("ignores %s", (value) => expect(orderNumberFromQuery(value)).toBeNull());
});

describe("validateContactFields", () => {
  const valid = { givenName: "Mina", familyName: "Rad", phone: "09125550931", message: "Hello, I have a question." };
  it("passes valid values", () => expect(validateContactFields(valid)).toEqual({ ok: true }));
  it("reports one code per field and the first invalid field in form order", () => {
    const result = validateContactFields({ givenName: "", familyName: "Rad", phone: "12", message: "short" });
    expect(result).toMatchObject({ ok: false, first: "givenName", errors: { givenName: "required", phone: "invalid", message: "too_short" } });
  });
  it("flags a message over 1000 characters", () => {
    expect(validateContactFields({ ...valid, message: "a".repeat(1001) })).toMatchObject({ ok: false, first: "message", errors: { message: "too_long" } });
  });
});

describe("telHref and contactAlternates", () => {
  it("keeps digits and a leading plus", () => {
    expect(telHref("021-1234 5678")).toBe("tel:02112345678");
    expect(telHref(" +98 (21) 1234 ")).toBe("tel:+98211234");
  });
  it("lists the reciprocal pair and x-default", () => {
    expect(contactAlternates("https://shop.test/")).toEqual([
      { hreflang: "fa-IR", href: "https://shop.test/contact" },
      { hreflang: "en", href: "https://shop.test/en/contact" },
      { hreflang: "x-default", href: "https://shop.test/contact" },
    ]);
  });
});
