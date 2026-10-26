import { describe, expect, it } from "vitest";
import { ATTENTION_TYPES } from "../../../shared/constants/notification-catalog";
import { inboxListQuerySchema, inboxReadAllBodySchema } from "../../../shared/schemas/admin-notifications";
import { buildInboxUrlQuery, inboxApiQuery, parseInboxUrl } from "../../../shared/utils/inbox-url";
import { visibleAttentionTypes } from "../../../shared/utils/inbox-types";
import { formatRelativeTime } from "../../../shared/utils/relative-time";

describe("inbox URL state", () => {
  it("defaults to Unread and every type, and writes nothing for the defaults", () => {
    expect(parseInboxUrl({})).toEqual({ tab: "unread" });
    expect(buildInboxUrlQuery({ tab: "unread" })).toEqual({});
  });

  it("round-trips tab and type, and drops what is invalid, including a page (the list scrolls)", () => {
    const state = { tab: "all", type: "review.awaiting_moderation" } as const;
    expect(parseInboxUrl(buildInboxUrlQuery(state))).toEqual(state);
    expect(parseInboxUrl({ tab: "open", type: "nope", page: "3" })).toEqual({ tab: "unread" });
  });

  it("always names the tab in the API query", () => {
    expect(inboxApiQuery({ tab: "unread" })).toEqual({ tab: "unread" });
  });
});

describe("inbox API schemas", () => {
  it("accepts the Popover's open tab with a limit and rejects an unknown type or a huge limit", () => {
    expect(inboxListQuerySchema.parse({ tab: "open", limit: "10" })).toMatchObject({ tab: "open", limit: 10, page: 1 });
    expect(inboxListQuerySchema.parse({ tab: "read", limit: "10" })).toMatchObject({ tab: "read", limit: 10 });
    expect(inboxListQuerySchema.safeParse({ type: "other" }).success).toBe(false);
    expect(inboxListQuerySchema.safeParse({ limit: "500" }).success).toBe(false);
    expect(inboxListQuerySchema.parse({}).tab).toBe("unread");
  });

  it("needs an ISO instant for the mark-all cutoff", () => {
    expect(inboxReadAllBodySchema.safeParse({ before: new Date().toISOString() }).success).toBe(true);
    expect(inboxReadAllBodySchema.safeParse({ before: "yesterday" }).success).toBe(false);
    expect(inboxReadAllBodySchema.safeParse({}).success).toBe(false);
  });
});

describe("visible attention types", () => {
  it("offers exactly the types the permissions reach", () => {
    expect(visibleAttentionTypes([])).toEqual([]);
    expect(visibleAttentionTypes(["moderate-reviews"])).toEqual(["review.awaiting_moderation"]);
    expect(visibleAttentionTypes(["issue-refunds"])).toEqual(["refund.awaiting_completion", "refund.details_added"]);
    expect(visibleAttentionTypes(["resolve-payment-reconciliation"])).toEqual(["refund.details_added", "reconciliation.needs_review"]);
  });

  it("covers every catalog type for an admin who holds every permission", () => {
    const all = ["manage-order-fulfillment", "review-cancellation-requests", "issue-refunds", "resolve-payment-reconciliation", "moderate-reviews", "manage-shop-content"];
    expect(visibleAttentionTypes(all)).toEqual(Object.keys(ATTENTION_TYPES));
  });
});

describe("relative time", () => {
  const now = new Date("2026-10-25T12:00:00Z");
  it("reads minutes, hours and days in the locale's words and digits", () => {
    expect(formatRelativeTime("2026-10-25T11:55:00Z", now, "en")).toBe("5 minutes ago");
    expect(formatRelativeTime("2026-10-25T09:00:00Z", now, "en")).toBe("3 hours ago");
    expect(formatRelativeTime("2026-10-23T12:00:00Z", now, "en")).toBe("2 days ago");
    expect(formatRelativeTime("2026-10-25T11:55:00Z", now, "fa")).toContain("۵");
  });

  it("reads under a minute, or a clock slightly ahead, as now", () => {
    expect(formatRelativeTime("2026-10-25T11:59:40Z", now, "en")).toBe("this minute");
    expect(formatRelativeTime("2026-10-25T12:00:30Z", now, "en")).toBe("this minute");
  });
});
