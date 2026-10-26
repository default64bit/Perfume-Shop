// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildDiscountListUrlQuery, parseDiscountListUrl } from "~~/shared/utils/discount-list-url";

describe("Discounts page URL state", () => {
  it("defaults to no search, no filter and page 1", () => {
    expect(parseDiscountListUrl({})).toEqual({ page: 1 });
  });

  it("reads q, status and page", () => {
    expect(parseDiscountListUrl({ q: " spring ", status: "scheduled", page: "3" })).toEqual({ q: "spring", status: "scheduled", page: 3 });
    for (const status of ["active", "scheduled", "ended", "disabled", "used_up"]) expect(parseDiscountListUrl({ status }).status).toBe(status);
  });

  it("drops unknown or invalid values", () => {
    expect(parseDiscountListUrl({ q: "  ", status: "expired", page: "0" })).toEqual({ page: 1 });
    expect(parseDiscountListUrl({ status: "Active", page: "1.5" })).toEqual({ page: 1 });
    expect(parseDiscountListUrl({ status: ["ended", "x"], page: ["2", "9"] })).toEqual({ status: "ended", page: 2 });
  });

  it("writes only what differs from the defaults, and round-trips", () => {
    expect(buildDiscountListUrlQuery({ page: 1 })).toEqual({});
    const state = { q: "عید", status: "used_up" as const, page: 4 };
    expect(buildDiscountListUrlQuery(state)).toEqual({ q: "عید", status: "used_up", page: "4" });
    expect(parseDiscountListUrl(buildDiscountListUrlQuery(state))).toEqual(state);
  });
});
