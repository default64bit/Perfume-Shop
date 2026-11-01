// @vitest-environment node
import { describe, expect, it } from "vitest";
import { automaticBucketSize, bucketsOf } from "~~/shared/utils/chart-buckets";
import { bucketLabel, bucketPeriod, compactTick } from "~~/shared/utils/chart-format";

describe("automaticBucketSize", () => {
  it.each([[1, "day"], [31, "day"], [32, "week"], [180, "week"], [181, "month"]] as const)("%i days is %s", (days, size) => {
    expect(automaticBucketSize(days)).toBe(size);
  });
});

describe("bucketsOf", () => {
  it("makes one bucket per day and flags only today as unfinished", () => {
    const buckets = bucketsOf("2026-11-01", "2026-11-03", "day", "2026-11-03");
    expect(buckets).toEqual([
      { from: "2026-11-01", to: "2026-11-01", partial: false },
      { from: "2026-11-02", to: "2026-11-02", partial: false },
      { from: "2026-11-03", to: "2026-11-03", partial: true },
    ]);
  });

  it("flags nothing as unfinished for a range that ended before today", () => {
    expect(bucketsOf("2026-10-01", "2026-10-03", "day", "2026-11-03").every((bucket) => !bucket.partial)).toBe(true);
  });

  it("cuts weeks at the range, from Saturday to Friday, and marks the cut ones partial", () => {
    // 2026-10-31 is a Saturday; the range starts on a Monday and ends on a Tuesday.
    const buckets = bucketsOf("2026-11-02", "2026-11-10", "week", "2026-12-01");
    expect(buckets).toEqual([
      { from: "2026-11-02", to: "2026-11-06", partial: true },
      { from: "2026-11-07", to: "2026-11-10", partial: true },
    ]);
  });

  it("follows Jalali months, which are 29 to 31 days", () => {
    // 1 Aban 1405 is 23 Oct 2026 and 1 Azar is 22 Nov 2026.
    const buckets = bucketsOf("2026-10-23", "2026-11-21", "month", "2026-12-30");
    expect(buckets).toEqual([{ from: "2026-10-23", to: "2026-11-21", partial: false }]);
  });
});

describe("chart text", () => {
  const bucket = { from: "2026-10-28", to: "2026-10-28", partial: false };
  it("labels a day in the locale's calendar and digits", () => {
    expect(bucketLabel(bucket, "day", "en")).toBe("28 Oct");
    expect(bucketLabel(bucket, "day", "fa")).toBe("۶ آبان");
  });
  it("labels a Jalali month in fa", () => {
    expect(bucketLabel({ from: "2026-10-23", to: "2026-11-21", partial: false }, "month", "fa")).toBe("آبان ۱۴۰۵");
  });
  it("gives one date for a day and a span otherwise", () => {
    expect(bucketPeriod(bucket, "en")).toBe("28 Oct 2026");
    expect(bucketPeriod({ from: "2026-10-24", to: "2026-10-30", partial: false }, "en")).toBe("24 Oct 2026 – 30 Oct 2026");
  });
  it("shortens axis ticks and keeps a real minus sign", () => {
    expect(compactTick(48_000_000, "en")).toBe("48M");
    expect(compactTick(-2_500, "en")).toBe("−2.5K");
    expect(compactTick(48_000_000, "fa")).toContain("۴۸");
  });
});
