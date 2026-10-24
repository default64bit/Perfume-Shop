// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildUserListUrlQuery, parseUserListUrl } from "~~/shared/utils/user-list-url";

const ROLE = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("Users page URL state", () => {
  it("defaults to no search, no filters and page 1", () => {
    expect(parseUserListUrl({})).toEqual({ page: 1 });
  });

  it("reads q, type, status, role and page", () => {
    expect(parseUserListUrl({ q: " mina ", type: "admin", status: "disabled", role: ROLE, page: "3" })).toEqual({ q: "mina", type: "admin", status: "disabled", role: ROLE, page: 3 });
  });

  it("drops unknown or invalid values", () => {
    expect(parseUserListUrl({ q: "  ", type: "all", status: "Active", role: "not-an-id", page: "0" })).toEqual({ page: 1 });
    expect(parseUserListUrl({ type: ["shopper", "admin"], page: ["2", "9"], page2: "1.5" })).toEqual({ type: "shopper", page: 2 });
    expect(parseUserListUrl({ page: "1.5" })).toEqual({ page: 1 });
  });

  it("writes only what differs from the defaults, and round-trips", () => {
    expect(buildUserListUrlQuery({ page: 1 })).toEqual({});
    const state = { q: "رضایی", type: "admin" as const, status: "active" as const, role: ROLE, page: 4 };
    expect(buildUserListUrlQuery(state)).toEqual({ q: "رضایی", type: "admin", status: "active", role: ROLE, page: "4" });
    expect(parseUserListUrl(buildUserListUrlQuery(state))).toEqual(state);
  });
});
