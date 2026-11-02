// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildPromotionListUrlQuery, parsePromotionListUrl } from "~~/shared/utils/promotion-list-url";

describe("Promotions page URL state", () => {
  it("defaults to no search, no filter and page 1", () => {
    expect(parsePromotionListUrl({ tab: "promotions" })).toEqual({ page: 1 });
  });

  it("reads q, status and page", () => {
    expect(parsePromotionListUrl({ q: " spring ", status: "scheduled", page: "3" })).toEqual({ q: "spring", status: "scheduled", page: 3 });
    for (const status of ["active", "scheduled", "ended", "disabled"]) expect(parsePromotionListUrl({ status }).status).toBe(status);
  });

  it("drops unknown or invalid values, including a discount-only status", () => {
    expect(parsePromotionListUrl({ q: "  ", status: "used_up", page: "0" })).toEqual({ page: 1 });
    expect(parsePromotionListUrl({ status: "Active", page: "1.5" })).toEqual({ page: 1 });
  });

  it("writes the promotions tab and only what differs from the defaults, and round-trips", () => {
    expect(buildPromotionListUrlQuery({ page: 1 })).toEqual({ tab: "promotions" });
    const state = { q: "بهار", status: "ended" as const, page: 4 };
    expect(buildPromotionListUrlQuery(state)).toEqual({ tab: "promotions", q: "بهار", status: "ended", page: "4" });
    expect(parsePromotionListUrl(buildPromotionListUrlQuery(state))).toEqual(state);
  });
});
