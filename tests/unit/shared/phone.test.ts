// @vitest-environment node
import { describe, expect, it } from "vitest";
import { normalizeDigits, normalizeIranianMobile } from "~~/shared/utils/phone";

describe("normalizeIranianMobile", () => {
  it.each([
    "09121234567",
    "9121234567",
    "989121234567",
    "+989121234567",
    "00989121234567",
    "0912 123 4567",
    "0912-123-4567",
    " +98 912 123 45 67 ",
    "(0912) 123.4567",
    "۰۹۱۲۱۲۳۴۵۶۷",
    "٠٩١٢١٢٣٤٥٦٧",
    "+۹۸ ۹۱۲ ۱۲۳ ۴۵۶۷",
    "۰۰۹۸۹۱۲۱۲۳۴۵۶۷",
  ])("normalizes %j to +989121234567", (input) => {
    expect(normalizeIranianMobile(input)).toBe("+989121234567");
  });

  it("maps equivalent forms to the same value", () => {
    expect(normalizeIranianMobile("0912 000 0000")).toBe(normalizeIranianMobile("+989120000000"));
  });

  it.each([
    "",
    "   ",
    "0912123456",
    "091212345678",
    "02112345678",
    "+12025550123",
    "+989 12 abc 4567",
    "+98912123456",
    "0098",
    "08121234567",
    "+9981212345678",
    "09121234567x",
    "9121234567 9121234567",
  ])("rejects %j", (input) => {
    expect(normalizeIranianMobile(input)).toBeNull();
  });

  it("rejects non-string input", () => {
    expect(normalizeIranianMobile(undefined as never)).toBeNull();
    expect(normalizeIranianMobile(9121234567 as never)).toBeNull();
  });
});

describe("normalizeDigits", () => {
  it("turns Persian and Arabic-Indic digits into ASCII and leaves the rest", () => {
    expect(normalizeDigits("۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789");
    expect(normalizeDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
    expect(normalizeDigits("a-1 ۲")).toBe("a-1 2");
  });
});
