// @vitest-environment node
import { describe, expect, it } from "vitest";
import { adminNavCountsSchema, formatNavCount } from "~~/shared/schemas/admin-nav-counts";

describe("nav count badge text", () => {
  it("is null for zero, missing and negative counts", () => {
    for (const count of [0, undefined, -1]) expect(formatNavCount(count, "en")).toBeNull();
  });

  it("uses the locale's digits", () => {
    expect(formatNavCount(12, "en")).toBe("12");
    expect(formatNavCount(12, "fa")).toBe("۱۲");
    expect(formatNavCount(1, "fa")).toBe("۱");
  });

  it("caps above 99", () => {
    expect(formatNavCount(99, "en")).toBe("99");
    expect(formatNavCount(100, "en")).toBe("99+");
    expect(formatNavCount(120, "fa")).toBe("۹۹+");
  });
});

describe("nav counts payload", () => {
  it("always carries the bell's count and accepts a whole non-negative queue count", () => {
    expect(adminNavCountsSchema.safeParse({}).success).toBe(false);
    expect(adminNavCountsSchema.safeParse({ inboxUnread: 0 }).success).toBe(true);
    expect(adminNavCountsSchema.safeParse({ inboxUnread: 0, pendingReviews: 0 }).success).toBe(true);
  });

  it("rejects a fractional, negative or non-numeric count", () => {
    for (const bad of [1.5, -1, "3"]) expect(adminNavCountsSchema.safeParse({ inboxUnread: 0, pendingReviews: bad }).success).toBe(false);
  });
});
