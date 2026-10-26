// @vitest-environment node
import { describe, expect, it } from "vitest";
import { amountDigits, formatAmountInput, parseAmount, validateAmount } from "~~/shared/utils/topup-amount";

const LIMITS = { minToman: 1_000, maxToman: 100_000_000 };

describe("parseAmount", () => {
  it.each([
    ["150000", 150_000],
    ["150,000", 150_000],
    ["۱۵۰٬۰۰۰", 150_000],
    ["١٥٠٠٠٠", 150_000],
    ["  1 000 ", 1_000],
    ["007", 7],
    ["12abc34", 1_234],
    ["1.5", 15],
  ])("reads %j as %s", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it.each(["", "   ", "abc", "-", "٫"])("reads %j as no amount", (input) => {
    expect(parseAmount(input)).toBeNull();
  });

  it("keeps only twelve digits so an absurd paste stays a safe integer", () => {
    expect(amountDigits("1".repeat(40))).toHaveLength(12);
    expect(Number.isSafeInteger(parseAmount("9".repeat(40)))).toBe(true);
  });
});

describe("formatAmountInput", () => {
  it("groups Western digits in en and Persian digits in fa", () => {
    expect(formatAmountInput("150000", 6, "en").text).toBe("150,000");
    expect(formatAmountInput("150000", 6, "fa").text).toBe("۱۵۰٬۰۰۰");
  });

  it("turns Western digits typed on a Persian keyboard-less device into Persian digits, and Persian into Western in en", () => {
    expect(formatAmountInput("1500", 4, "fa").text).toBe("۱٬۵۰۰");
    expect(formatAmountInput("۱۵۰۰", 4, "en").text).toBe("1,500");
  });

  it("drops everything that is not a digit and clears an empty field", () => {
    expect(formatAmountInput("1a2b3", 5, "en").text).toBe("123");
    expect(formatAmountInput("abc", 3, "en")).toEqual({ text: "", caret: 0 });
    expect(formatAmountInput("", 0, "fa")).toEqual({ text: "", caret: 0 });
  });

  it("keeps the caret after the same digit as separators appear and disappear", () => {
    // Typing the fourth digit at the end: 1,234 with the caret at the end.
    expect(formatAmountInput("1234", 4, "en")).toEqual({ text: "1,234", caret: 5 });
    // Typing in the middle of 1,234: after "1,2" typed "9" -> "1,29,34" -> 129,34 digits before caret = 3.
    expect(formatAmountInput("1,29,34", 4, "en")).toEqual({ text: "12,934", caret: 4 });
    // Deleting the separator by backspace: "1234" with the caret after the first digit.
    expect(formatAmountInput("1234", 1, "en")).toEqual({ text: "1,234", caret: 1 });
    // The caret before the first digit stays there.
    expect(formatAmountInput("1,234", 0, "en").caret).toBe(0);
  });

  it("counts Persian digits when placing the caret", () => {
    expect(formatAmountInput("۱۲۳۴", 2, "fa")).toEqual({ text: "۱٬۲۳۴", caret: 3 });
  });
});

describe("validateAmount", () => {
  it("accepts exactly the limits", () => {
    expect(validateAmount(1_000, LIMITS)).toBeUndefined();
    expect(validateAmount(100_000_000, LIMITS)).toBeUndefined();
    expect(validateAmount(5_000, LIMITS)).toBeUndefined();
  });

  it("names why an amount cannot be sent", () => {
    expect(validateAmount(null, LIMITS)).toBe("required");
    expect(validateAmount(0, LIMITS)).toBe("required");
    expect(validateAmount(999, LIMITS)).toBe("too_small");
    expect(validateAmount(100_000_001, LIMITS)).toBe("too_large");
  });

  it("uses the limits it is given, not constants", () => {
    expect(validateAmount(5_000, { minToman: 10_000, maxToman: 50_000 })).toBe("too_small");
    expect(validateAmount(60_000, { minToman: 10_000, maxToman: 50_000 })).toBe("too_large");
  });
});
