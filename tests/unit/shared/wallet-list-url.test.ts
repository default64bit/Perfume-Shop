// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildWalletListUrlQuery, parseWalletListUrl } from "~~/shared/utils/wallet-list-url";

describe("Wallets page URL state", () => {
  it("defaults to no search, no filter and page 1", () => {
    expect(parseWalletListUrl({})).toEqual({ page: 1 });
  });

  it("reads q, filter and page", () => {
    expect(parseWalletListUrl({ q: " sara ", filter: "held", page: "3" })).toEqual({ q: "sara", filter: "held", page: 3 });
  });

  it("drops unknown or invalid values", () => {
    expect(parseWalletListUrl({ q: "  ", filter: "all", page: "0" })).toEqual({ page: 1 });
    expect(parseWalletListUrl({ filter: "Balance", page: "1.5" })).toEqual({ page: 1 });
    expect(parseWalletListUrl({ filter: ["pending", "x"], page: ["2", "9"] })).toEqual({ filter: "pending", page: 2 });
  });

  it("writes only what differs from the defaults, and round-trips", () => {
    expect(buildWalletListUrlQuery({ page: 1 })).toEqual({});
    const state = { q: "رضایی", filter: "balance" as const, page: 4 };
    expect(buildWalletListUrlQuery(state)).toEqual({ q: "رضایی", filter: "balance", page: "4" });
    expect(parseWalletListUrl(buildWalletListUrlQuery(state))).toEqual(state);
  });
});
