// @vitest-environment node
import { describe, expect, it } from "vitest";
import { formatDateTime, formatTime } from "~~/shared/utils/format-date";
import { signedAmount, walletTypeKey } from "~~/shared/utils/wallet";

describe("signedAmount", () => {
  it("gives a credit a plus, a debit a real minus sign (U+2212), and groups the digits", () => {
    expect(signedAmount(500_000, "en")).toEqual({ sign: "+", digits: "500,000", direction: "increase" });
    expect(signedAmount(-200_000, "en")).toEqual({ sign: "−", digits: "200,000", direction: "decrease" });
  });

  it("uses Persian digits and the Persian thousands separator in fa", () => {
    expect(signedAmount(1_250_000, "fa")).toEqual({ sign: "+", digits: "۱٬۲۵۰٬۰۰۰", direction: "increase" });
    expect(signedAmount(-3_000, "fa")).toEqual({ sign: "−", digits: "۳٬۰۰۰", direction: "decrease" });
  });

  it("is never zero-signed: an adjustment is always a real movement", () => {
    expect(signedAmount(1, "en").sign).toBe("+");
    expect(signedAmount(-1, "en").sign).toBe("−");
  });
});

describe("walletTypeKey", () => {
  it("maps every ledger type to its message key", () => {
    expect(walletTypeKey("topup_credit")).toBe("topupCredit");
    expect(walletTypeKey("late_topup_credit")).toBe("lateTopupCredit");
    expect(walletTypeKey("order_debit")).toBe("orderDebit");
    expect(walletTypeKey("refund_credit")).toBe("refundCredit");
    expect(walletTypeKey("adjustment")).toBe("adjustment");
  });
});

describe("formatDateTime and formatTime (business time zone Asia/Tehran)", () => {
  // Tehran is UTC+3:30 all year (no daylight saving since 2022): 20:30Z is already midnight of the next day there.
  const iso = "2026-10-23T20:30:00.000Z";

  it("shows the Tehran wall-clock time, 24-hour, in the locale's digits", () => {
    expect(formatTime(iso, "en")).toBe("00:00");
    expect(formatTime(iso, "fa")).toBe("۰۰:۰۰");
    expect(formatTime("2026-10-23T08:05:00.000Z", "en")).toBe("11:35");
  });

  it("puts the Tehran date first: Gregorian in en, Jalali in fa (the day rolls over at Tehran midnight)", () => {
    expect(formatDateTime(iso, "en")).toBe("24 Oct 2026, 00:00");
    expect(formatDateTime(iso, "fa")).toMatch(/^۲ آبان ۱۴۰۵/);
    expect(formatDateTime(iso, "fa")).toContain("۰۰:۰۰");
  });

  it("accepts a Date as well as an ISO string", () => {
    expect(formatTime(new Date(iso), "en")).toBe("00:00");
  });
});
