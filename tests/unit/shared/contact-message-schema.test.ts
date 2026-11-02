import { describe, expect, it } from "vitest";
import { CONTACT_MESSAGE_BODY_MAX, CONTACT_MESSAGE_BODY_MIN, CONTACT_MESSAGE_NAME_MAX, contactMessageSubmitSchema } from "../../../shared/schemas/contact-message";

const valid = { givenName: "Mina", familyName: "Rad", phone: "09121234567", message: "Hello, I have a question.", locale: "en", token: "t" };
const parse = (overrides: Record<string, unknown> = {}) => contactMessageSubmitSchema.safeParse({ ...valid, ...overrides });
const issues = (result: ReturnType<typeof parse>) => (result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`));

// shop-content spec "Contact messages": names 1 to 50, phone through the Iranian normalizer, message 10 to 1,000.
describe("contact message submit body", () => {
  it("accepts a valid body and stores the phone canonically", () => {
    const result = parse();
    expect(result.success && result.data).toMatchObject({ givenName: "Mina", familyName: "Rad", phone: "+989121234567", locale: "en" });
  });

  describe("names", () => {
    it("trim, collapse inner whitespace, and accept 1 to 50 characters", () => {
      const result = parse({ givenName: "  Ali   Reza ", familyName: "ر" });
      expect(result.success && result.data.givenName).toBe("Ali Reza");
      expect(parse({ givenName: "a".repeat(CONTACT_MESSAGE_NAME_MAX), familyName: "b".repeat(CONTACT_MESSAGE_NAME_MAX) }).success).toBe(true);
    });
    it("reject blank, 51 characters, control characters and a non-string", () => {
      expect(issues(parse({ givenName: "   " }))).toContain("givenName:required");
      expect(issues(parse({ familyName: "b".repeat(CONTACT_MESSAGE_NAME_MAX + 1) }))).toContain("familyName:too_long");
      expect(issues(parse({ givenName: "Mi\u0007na" }))).toContain("givenName:invalid");
      expect(issues(parse({ givenName: 5 }))).toContain("givenName:invalid");
      expect(issues(parse({ familyName: undefined }))).toContain("familyName:required");
    });
  });

  describe("phone", () => {
    it("accepts a mobile or a landline with its area code, in any digit script and spelling", () => {
      for (const phone of ["09121234567", "+98 912 123 4567", "۰۹۱۲۱۲۳۴۵۶۷", "021 1234 5678", "+982112345678", "0098 21 12345678"]) expect(parse({ phone }).success, phone).toBe(true);
      expect((parse({ phone: "021 1234 5678" }) as { data: { phone: string } }).data.phone).toBe("+982112345678");
    });
    it("rejects anything else", () => {
      for (const phone of ["1234567", "0912123456", "09121234567890", "abc", "+1 202 555 0100", "09-12-1234-5679x"]) expect(issues(parse({ phone })), phone).toContain("phone:invalid");
      expect(issues(parse({ phone: "  " }))).toContain("phone:required");
    });
  });

  describe("message", () => {
    it("accepts 10 to 1,000 characters after trimming, keeps line breaks", () => {
      expect(parse({ message: "a".repeat(CONTACT_MESSAGE_BODY_MIN) }).success).toBe(true);
      expect(parse({ message: "a".repeat(CONTACT_MESSAGE_BODY_MAX) }).success).toBe(true);
      const result = parse({ message: "  line one\r\nline two  " });
      expect(result.success && result.data.message).toBe("line one\nline two");
    });
    it("rejects 9 and 1,001 characters, blank and control characters", () => {
      expect(issues(parse({ message: "a".repeat(CONTACT_MESSAGE_BODY_MIN - 1) }))).toContain("message:too_short");
      expect(issues(parse({ message: `  ${"a".repeat(CONTACT_MESSAGE_BODY_MIN - 1)}  ` }))).toContain("message:too_short");
      expect(issues(parse({ message: "a".repeat(CONTACT_MESSAGE_BODY_MAX + 1) }))).toContain("message:too_long");
      expect(issues(parse({ message: "   " }))).toContain("message:required");
      expect(issues(parse({ message: "hello\u0000world, more" }))).toContain("message:invalid");
    });
  });

  it("needs a language the shop has, and a token", () => {
    expect(issues(parse({ locale: "de" }))).toContain("locale:invalid");
    expect(issues(parse({ token: "" }))).toContain("token:required");
    expect(issues(parse({ token: undefined }))).toContain("token:required");
  });

  it("passes the honeypot field through untouched", () => {
    const result = parse({ website: "http://spam.example" });
    expect(result.success && result.data.website).toBe("http://spam.example");
  });
});
