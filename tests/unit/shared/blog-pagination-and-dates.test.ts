// @vitest-environment node
import { describe, expect, it } from "vitest";
import { shouldShowLastUpdated, tehranCalendarDay } from "../../../shared/utils/blog-dates";
import {
  BLOG_PAGE_1_SIZE,
  BLOG_PAGE_SIZE,
  blogPageLimit,
  blogPageOffset,
  blogPageRange,
  blogTotalPages,
} from "../../../shared/utils/blog-pagination";

describe("blog pagination math (19 on page 1, 18 on pages 2+)", () => {
  it("uses 19 items on page 1 and 18 on every subsequent page", () => {
    expect(BLOG_PAGE_1_SIZE).toBe(19);
    expect(BLOG_PAGE_SIZE).toBe(18);
    expect(blogPageLimit(1)).toBe(19);
    expect(blogPageLimit(2)).toBe(18);
    expect(blogPageLimit(5)).toBe(18);
  });

  it("computes exact SQL offsets across pages", () => {
    expect(blogPageOffset(1)).toBe(0);
    expect(blogPageOffset(2)).toBe(19);
    expect(blogPageOffset(3)).toBe(37);
    expect(blogPageOffset(4)).toBe(55);
  });

  it.each([
    [0, 0],
    [1, 1],
    [19, 1],
    [20, 2],
    [37, 2],
    [38, 3],
    [40, 3],
    [55, 3],
    [56, 4],
  ])("computes totalPages(%i) === %i", (total, expected) => {
    expect(blogTotalPages(total)).toBe(expected);
  });

  it("bundles limit, offset, and totalPages in blogPageRange", () => {
    expect(blogPageRange(1, 40)).toEqual({ limit: 19, offset: 0, totalPages: 3 });
    expect(blogPageRange(2, 40)).toEqual({ limit: 18, offset: 19, totalPages: 3 });
    expect(blogPageRange(3, 40)).toEqual({ limit: 18, offset: 37, totalPages: 3 });
    expect(blogPageRange(0, 10)).toEqual({ limit: 19, offset: 0, totalPages: 1 });
  });
});

describe("blog Tehran-day Last updated visibility", () => {
  it("hides Last updated when edited on the same Asia/Tehran calendar day", () => {
    // 2026-12-19 19:00 UTC = 22:30 Tehran; 20:20 UTC = 23:50 Tehran (same Tehran day)
    expect(tehranCalendarDay("2026-12-19T19:00:00Z")).toBe("2026-12-19");
    expect(tehranCalendarDay("2026-12-19T20:20:00Z")).toBe("2026-12-19");
    expect(shouldShowLastUpdated("2026-12-19T19:00:00Z", "2026-12-19T20:20:00Z")).toBe(false);
    expect(shouldShowLastUpdated("2026-12-19T10:00:00Z", "2026-12-19T10:00:00Z")).toBe(false);
  });

  it("shows Last updated when contentUpdatedAt crosses midnight in Asia/Tehran (even on the same UTC date)", () => {
    // 2026-12-19 20:20 UTC = 23:50 Tehran (Dec 19); 20:40 UTC = 00:10 Tehran (Dec 20)
    expect(tehranCalendarDay("2026-12-19T20:20:00Z")).toBe("2026-12-19");
    expect(tehranCalendarDay("2026-12-19T20:40:00Z")).toBe("2026-12-20");
    expect(shouldShowLastUpdated("2026-12-19T20:20:00Z", "2026-12-19T20:40:00Z")).toBe(true);
  });

  it("returns false for earlier, null, undefined, or invalid dates", () => {
    expect(shouldShowLastUpdated("2026-12-20T10:00:00Z", "2026-12-19T10:00:00Z")).toBe(false);
    expect(shouldShowLastUpdated("2026-12-19T10:00:00Z", null)).toBe(false);
    expect(shouldShowLastUpdated(null, "2026-12-20T10:00:00Z")).toBe(false);
    expect(shouldShowLastUpdated("not-a-date", "2026-12-20T10:00:00Z")).toBe(false);
  });
});
