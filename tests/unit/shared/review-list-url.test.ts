// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildReviewListUrlQuery, parseReviewListUrl, reviewListApiQuery } from "~~/shared/utils/review-list-url";

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("Reviews page URL state", () => {
  it("defaults to Pending, page 1, nothing else", () => {
    expect(parseReviewListUrl({})).toEqual({ status: "pending", page: 1 });
  });

  it("reads every parameter", () => {
    expect(parseReviewListUrl({ status: "hidden", q: " oud ", ranking: "4", page: "3", review: ID.toUpperCase() })).toEqual({ status: "hidden", q: "oud", ranking: 4, page: 3, review: ID });
  });

  it("drops unknown or invalid values", () => {
    expect(parseReviewListUrl({ status: "all", q: "  ", ranking: "6", page: "0", review: "nope" })).toEqual({ status: "pending", page: 1 });
    expect(parseReviewListUrl({ ranking: "2.5", page: "x" })).toEqual({ status: "pending", page: 1 });
    expect(parseReviewListUrl({ status: ["verified", "x"], ranking: ["0", "3"] })).toEqual({ status: "verified", page: 1 });
  });

  it("writes only what differs from the defaults", () => {
    expect(buildReviewListUrlQuery({ status: "pending", page: 1 })).toEqual({});
    expect(buildReviewListUrlQuery({ status: "rejected", q: "x", ranking: 2, page: 2, review: ID })).toEqual({ status: "rejected", q: "x", ranking: "2", page: "2", review: ID });
  });

  it("round-trips", () => {
    const state = { status: "verified" as const, q: "عود", ranking: 5, page: 4, review: ID };
    expect(parseReviewListUrl(buildReviewListUrlQuery(state))).toEqual(state);
  });

  it("sends the API always the status and never the open review", () => {
    expect(reviewListApiQuery({ status: "pending", page: 1, review: ID })).toEqual({ status: "pending" });
    expect(reviewListApiQuery({ status: "hidden", q: "a", ranking: 1, page: 2 })).toEqual({ status: "hidden", q: "a", ranking: "1", page: "2" });
  });
});
