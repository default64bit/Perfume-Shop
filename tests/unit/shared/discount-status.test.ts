// @vitest-environment node
import { describe, expect, it } from "vitest";
import { discountListQuerySchema } from "~~/shared/schemas/admin-discounts";
import { deriveDiscountStatus, type DiscountStatusInput } from "~~/shared/utils/discount-status";

const START = new Date("2026-03-20T20:30:00.000Z"); // 1 Farvardin 1405, 00:00 in Asia/Tehran
const END = new Date("2026-03-21T20:30:00.000Z");
const code = (over: Partial<DiscountStatusInput> = {}): DiscountStatusInput => ({ enabled: true, startsAt: START, endsAt: END, maxRedemptions: null, usedCount: 0, ...over });
const at = (instant: Date) => new Date(instant.getTime());

describe("deriveDiscountStatus", () => {
  it("is Active inside the window, the start included and the end excluded", () => {
    expect(deriveDiscountStatus(code(), at(START))).toBe("active");
    expect(deriveDiscountStatus(code(), new Date(START.getTime() + 1))).toBe("active");
    expect(deriveDiscountStatus(code(), new Date(END.getTime() - 1))).toBe("active");
  });

  it("is Scheduled before the start and Ended at and after the end, to the millisecond", () => {
    expect(deriveDiscountStatus(code(), new Date(START.getTime() - 1))).toBe("scheduled");
    expect(deriveDiscountStatus(code(), at(END))).toBe("ended");
    expect(deriveDiscountStatus(code(), new Date(END.getTime() + 1))).toBe("ended");
  });

  it("is Disabled whatever the window or the usage", () => {
    for (const now of [new Date(START.getTime() - 1), START, END]) expect(deriveDiscountStatus(code({ enabled: false, maxRedemptions: 1, usedCount: 1 }), now)).toBe("disabled");
  });

  it("is Used up when the limit is reached, ahead of Scheduled and Ended, but not when there is room or no limit", () => {
    expect(deriveDiscountStatus(code({ maxRedemptions: 50, usedCount: 50 }), at(START))).toBe("used_up");
    expect(deriveDiscountStatus(code({ maxRedemptions: 50, usedCount: 50 }), new Date(START.getTime() - 1))).toBe("used_up");
    expect(deriveDiscountStatus(code({ maxRedemptions: 50, usedCount: 50 }), at(END))).toBe("used_up");
    expect(deriveDiscountStatus(code({ maxRedemptions: 50, usedCount: 49 }), at(START))).toBe("active");
    expect(deriveDiscountStatus(code({ maxRedemptions: null, usedCount: 9_999 }), at(START))).toBe("active");
  });

  it("reads a window given as ISO text the same as one given as dates", () => {
    expect(deriveDiscountStatus(code({ startsAt: START.toISOString(), endsAt: END.toISOString() }), at(START))).toBe("active");
  });
});

describe("discount list query", () => {
  it("defaults to page 1 with no status, and accepts each status", () => {
    expect(discountListQuerySchema.parse({})).toEqual({ page: 1 });
    for (const status of ["active", "scheduled", "ended", "disabled", "used_up"]) expect(discountListQuerySchema.parse({ status })).toEqual({ page: 1, status });
  });

  it("rejects an unknown status", () => {
    expect(discountListQuerySchema.safeParse({ status: "expired" }).success).toBe(false);
    expect(discountListQuerySchema.safeParse({ status: "" }).success).toBe(false);
  });
});
