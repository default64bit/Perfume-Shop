import { describe, expect, it } from "vitest";
import { buildOrderListUrlQuery, hasOrderFilters, orderListApiQuery, parseOrderListUrl, parseOrderNumberQuery } from "~~/shared/utils/order-list-url";

describe("the Orders page URL state", () => {
  it("defaults to the Needs action tab on page 1 with nothing filtered", () => {
    expect(parseOrderListUrl({})).toEqual({ tab: "needs-action", page: 1 });
    expect(buildOrderListUrlQuery({ tab: "needs-action", page: 1 })).toEqual({});
  });

  it("reads every parameter", () => {
    const state = parseOrderListUrl({ tab: "all", state: "paid", q: " Sara ", from: "2026-10-01", to: "2026-10-25", flag: "gift-wrap", page: "3" });
    expect(state).toEqual({ tab: "all", state: "paid", q: "Sara", from: "2026-10-01", to: "2026-10-25", flag: "gift-wrap", page: 3 });
  });

  it("drops invalid values: an unknown tab, state or flag, a bad day, a bad page", () => {
    expect(parseOrderListUrl({ tab: "later", state: "shipped", flag: "nope", from: "2026-02-30", to: "yesterday", page: "0" })).toEqual({ tab: "needs-action", page: 1 });
    expect(parseOrderListUrl({ tab: "all", state: "bogus", page: "x" })).toEqual({ tab: "all", page: 1 });
    expect(parseOrderListUrl({ page: "2.5" }).page).toBe(1);
  });

  it("keeps the State select to the All tab", () => {
    expect(parseOrderListUrl({ tab: "needs-action", state: "paid" }).state).toBeUndefined();
    expect(buildOrderListUrlQuery({ tab: "needs-action", state: "paid", page: 1 })).toEqual({});
  });

  it("writes only what differs from the defaults, and the API query always names the tab", () => {
    expect(buildOrderListUrlQuery({ tab: "all", q: "09121234567", page: 2 })).toEqual({ tab: "all", q: "09121234567", page: "2" });
    expect(orderListApiQuery({ tab: "needs-action", page: 1 })).toEqual({ tab: "needs-action" });
  });

  it("keeps the oldest-first sort to the All tab and drops an unknown one", () => {
    expect(parseOrderListUrl({ tab: "all", state: "paid", sort: "oldest" })).toMatchObject({ tab: "all", state: "paid", sort: "oldest" });
    expect(parseOrderListUrl({ tab: "needs-action", sort: "oldest" }).sort).toBeUndefined();
    expect(parseOrderListUrl({ tab: "all", sort: "newest" }).sort).toBeUndefined();
    expect(buildOrderListUrlQuery({ tab: "all", state: "paid", sort: "oldest", page: 1 })).toEqual({ tab: "all", state: "paid", sort: "oldest" });
    expect(buildOrderListUrlQuery({ tab: "needs-action", sort: "oldest", page: 1 })).toEqual({});
  });

  it("knows when a filter is active", () => {
    expect(hasOrderFilters({ tab: "all", page: 1 })).toBe(false);
    expect(hasOrderFilters({ tab: "all", page: 1, flag: "gift-wrap" })).toBe(true);
    expect(hasOrderFilters({ tab: "all", page: 1, from: "2026-10-01" })).toBe(true);
  });

  it("reads an order number in any digits and refuses anything else", () => {
    expect(parseOrderNumberQuery("100007")).toBe(100007);
    expect(parseOrderNumberQuery("۱۰۰۰۰۷")).toBe(100007);
    expect(parseOrderNumberQuery("١٠٠٠٠٧")).toBe(100007);
    expect(parseOrderNumberQuery("10a")).toBeNull();
    expect(parseOrderNumberQuery("")).toBeNull();
    expect(parseOrderNumberQuery("9".repeat(20))).toBeNull();
  });
});
