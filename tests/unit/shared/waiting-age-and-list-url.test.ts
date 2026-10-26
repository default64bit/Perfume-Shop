import { describe, expect, it } from "vitest";
import { buildCancellationListUrlQuery, cancellationListApiQuery, parseCancellationListUrl } from "../../../shared/utils/cancellation-list-url";
import { waitingAge } from "../../../shared/utils/waiting-age";

const NOW = new Date("2026-10-25T12:00:00Z");

describe("waitingAge", () => {
  it("uses the largest whole unit", () => {
    expect(waitingAge("2026-10-25T11:59:30Z", NOW)).toEqual({ unit: "minutes", n: 0 });
    expect(waitingAge("2026-10-25T11:15:00Z", NOW)).toEqual({ unit: "minutes", n: 45 });
    expect(waitingAge("2026-10-25T11:00:00Z", NOW)).toEqual({ unit: "hours", n: 1 });
    expect(waitingAge("2026-10-25T09:10:00Z", NOW)).toEqual({ unit: "hours", n: 2 });
    expect(waitingAge("2026-10-24T12:00:00Z", NOW)).toEqual({ unit: "days", n: 1 });
    expect(waitingAge("2026-10-20T00:00:00Z", NOW)).toEqual({ unit: "days", n: 5 });
  });
  it("never goes negative", () => {
    expect(waitingAge("2026-10-25T12:05:00Z", NOW)).toEqual({ unit: "minutes", n: 0 });
  });
});

describe("the queue's URL state (X1)", () => {
  it("defaults to Pending and drops unknown values", () => {
    expect(parseCancellationListUrl({})).toEqual({ tab: "pending", page: 1 });
    expect(parseCancellationListUrl({ tab: "bogus", page: "0", q: "  " })).toEqual({ tab: "pending", page: 1 });
    expect(parseCancellationListUrl({ tab: "rejected", page: "3", q: " 0912 " })).toEqual({ tab: "rejected", page: 3, q: "0912" });
  });
  it("writes only what differs from the defaults and always names the tab for the API", () => {
    expect(buildCancellationListUrlQuery({ tab: "pending", page: 1 })).toEqual({});
    expect(buildCancellationListUrlQuery({ tab: "approved", page: 2, q: "1" })).toEqual({ tab: "approved", q: "1", page: "2" });
    expect(cancellationListApiQuery({ tab: "pending", page: 1 })).toEqual({ tab: "pending" });
  });
});
