// @vitest-environment node
import { describe, expect, it } from "vitest";
import { paymentDeadline } from "~~/shared/utils/payment-deadline";
import { topupCreateSchema } from "~~/shared/schemas/topup";

const created = new Date("2026-10-23T12:00:00.000Z");
const minutesAfter = (n: number) => new Date(created.getTime() + n * 60_000).toISOString();

describe("paymentDeadline", () => {
  it.each([
    [0, 15],
    [1, 25],
    [2, 35],
    [3, 45],
  ])("is created + 15 minutes + 10 minutes x n: %s redirects give %s minutes", (redirects, minutes) => {
    expect(paymentDeadline(created, redirects).toISOString()).toBe(minutesAfter(minutes));
  });

  it("never moves from the creation time: the same inputs give the same deadline", () => {
    expect(paymentDeadline(created, 2).getTime()).toBe(paymentDeadline(created, 2).getTime());
    expect(paymentDeadline(new Date(created.getTime() + 7), 3).getTime() - paymentDeadline(created, 3).getTime()).toBe(7);
  });

  it.each([-1, 4, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("refuses %s redirects", (redirects) => {
    expect(() => paymentDeadline(created, redirects)).toThrow(RangeError);
  });
});

describe("topupCreateSchema", () => {
  it("takes an integer amount and defaults the locale to Persian", () => {
    expect(topupCreateSchema.parse({ amountToman: 150_000 })).toEqual({ amountToman: 150_000, locale: "fa" });
    expect(topupCreateSchema.parse({ amountToman: 5_000, locale: "en" })).toEqual({ amountToman: 5_000, locale: "en" });
  });

  it.each([0, -5, 1.5, "100", null, Number.NaN, 2 ** 53, undefined])("rejects the amount %s", (amountToman) => {
    expect(topupCreateSchema.safeParse({ amountToman }).success).toBe(false);
  });

  it("rejects an unknown locale and any extra key (the user, the status, the deadline)", () => {
    expect(topupCreateSchema.safeParse({ amountToman: 5_000, locale: "de" }).success).toBe(false);
    for (const extra of [{ userId: "x" }, { status: "settled" }, { deadlineAt: "2030-01-01" }, { redirectCount: 0 }]) {
      expect(topupCreateSchema.safeParse({ amountToman: 5_000, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
  });
});
