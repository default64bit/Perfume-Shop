// @vitest-environment node
import { describe, expect, it } from "vitest";
import { REPORT_KEYS, allowedReports, isReportKey } from "~~/shared/constants/analytics";
import { bucketOptions, buildReportToolbarQuery, customRangeError, effectiveBucket, parseReportToolbar, reportApiQuery } from "~~/shared/utils/report-query";

const NOW = new Date("2026-11-02T10:30:00.000Z");

describe("the Reports toolbar URL", () => {
  it("defaults to Last 30 days, automatic bucket, comparison on, and builds an empty query for it", () => {
    const state = parseReportToolbar({}, NOW);
    expect(state).toEqual({ range: { kind: "preset", key: "last-30-days" }, by: null, compare: true });
    expect(buildReportToolbarQuery(state)).toEqual({});
  });
  it("round-trips a preset, a bucket and comparison off", () => {
    const query = { range: "last-90-days", by: "week", compare: "0" };
    expect(buildReportToolbarQuery(parseReportToolbar(query, NOW))).toEqual(query);
  });
  it("round-trips a custom range and drops invalid values without an error", () => {
    expect(buildReportToolbarQuery(parseReportToolbar({ from: "2026-09-01", to: "2026-10-01", range: "today" }, NOW))).toEqual({ from: "2026-09-01", to: "2026-10-01" });
    expect(parseReportToolbar({ from: "2026-09-01", to: "2027-01-01" }, NOW).range).toEqual({ kind: "preset", key: "last-30-days" });
    expect(parseReportToolbar({ range: "forever", by: "year", compare: "yes" }, NOW)).toEqual({ range: { kind: "preset", key: "last-30-days" }, by: null, compare: true });
  });
  it("sends only the range and bucket to the API", () => {
    expect(reportApiQuery({ range: { kind: "preset", key: "today" }, by: "day", compare: false })).toEqual({ range: "today", by: "day" });
    expect(reportApiQuery({ range: { kind: "custom", from: "2026-09-01", to: "2026-09-30" }, by: null, compare: true })).toEqual({ from: "2026-09-01", to: "2026-09-30" });
  });
});

describe("custom ranges and buckets", () => {
  it("rejects From after To, a future To and more than two years", () => {
    expect(customRangeError("2026-10-05", "2026-10-01", NOW)).toBe("order");
    expect(customRangeError("2026-10-01", "2026-11-03", NOW)).toBe("future");
    expect(customRangeError("2024-01-01", "2026-11-02", NOW)).toBe("too-long");
    expect(customRangeError("2024-11-03", "2026-11-02", NOW)).toBeNull();
  });
  it("offers daily up to 92 days, weekly from 14 and monthly from 60", () => {
    expect(bucketOptions(1)).toEqual(["day"]);
    expect(bucketOptions(14)).toEqual(["day", "week"]);
    expect(bucketOptions(60)).toEqual(["day", "week", "month"]);
    expect(bucketOptions(93)).toEqual(["week", "month"]);
  });
  it("uses the admin's size only when it suits the range, else the automatic one", () => {
    expect(effectiveBucket("month", 30)).toBe("day");
    expect(effectiveBucket("week", 30)).toBe("week");
    expect(effectiveBucket(null, 120)).toBe("week");
  });
});

describe("which reports an admin may open", () => {
  const has = (...keys: string[]) => (key: string) => keys.includes(key);
  it("needs view-analytics plus the report's own key", () => {
    expect(REPORT_KEYS).toEqual(["sales", "products", "customers", "orders", "payments", "cancellations", "wallet", "discounts"]);
    expect(allowedReports(has("view-analytics", "view-orders") as never)).toEqual(["sales", "products", "orders", "payments"]);
    expect(allowedReports(has("view-analytics", "view-users", "manage-discounts") as never)).toEqual(["customers", "discounts"]);
    expect(allowedReports(has("view-analytics", "view-wallet-transactions", "review-cancellation-requests") as never)).toEqual(["cancellations", "wallet"]);
    expect(allowedReports(has("view-orders", "view-users", "view-wallet-transactions") as never)).toEqual([]);
    expect(allowedReports(has("view-analytics") as never)).toEqual([]);
    expect(allowedReports(has("view-orders") as never)).toEqual([]);
    expect(isReportKey("sales")).toBe(true);
    expect(isReportKey("reviews")).toBe(false);
  });
});
