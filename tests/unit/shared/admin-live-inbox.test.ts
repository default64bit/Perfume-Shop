// @vitest-environment node
import { describe, expect, it } from "vitest";
import { adminDocumentTitle, diffNavCounts, navPollDelay } from "~~/shared/utils/admin-live-inbox";

const A = { id: "0b9f8c1e-3a52-4f6e-9d1a-7c2e5b8a4d10", createdAt: "2026-11-07T10:00:00.000Z" };
const B = { id: "1c0a9d2f-4b63-4a7f-8e2b-8d3f6c9b5e21", createdAt: "2026-11-07T10:01:00.000Z" };

describe("navPollDelay", () => {
  it("is 20 s, then doubles per failure up to 2 minutes", () => {
    expect([0, 1, 2, 3, 4, 10].map(navPollDelay)).toEqual([20_000, 40_000, 80_000, 120_000, 120_000, 120_000]);
  });
});

describe("diffNavCounts", () => {
  it("treats a missing previous answer as a baseline, not a change", () => {
    expect(diffNavCounts(null, { inboxUnread: 3, newest: A })).toMatchObject({ previous: null, changed: false, newestMoved: false });
  });

  it("is unchanged for equal answers", () => {
    expect(diffNavCounts({ inboxUnread: 1, newest: A, pendingReviews: 2 }, { inboxUnread: 1, newest: { ...A }, pendingReviews: 2 }).changed).toBe(false);
  });

  it("sees newest move, appear and disappear", () => {
    expect(diffNavCounts({ inboxUnread: 1, newest: A }, { inboxUnread: 1, newest: B })).toMatchObject({ changed: true, newestMoved: true, unreadChanged: false });
    expect(diffNavCounts({ inboxUnread: 0, newest: null }, { inboxUnread: 1, newest: A })).toMatchObject({ newestMoved: true, unreadChanged: true });
    expect(diffNavCounts({ inboxUnread: 1, newest: A }, { inboxUnread: 0, newest: null }).newestMoved).toBe(true);
  });

  it("lists the queue counts that changed, including one that appears or disappears", () => {
    const change = diffNavCounts({ inboxUnread: 1, newest: A, ordersNeedingAction: 1, pendingReviews: 4 }, { inboxUnread: 1, newest: A, ordersNeedingAction: 2, newContactMessages: 1, pendingReviews: 4 });
    expect(change.changedQueues).toEqual(["ordersNeedingAction", "newContactMessages"]);
    expect(change.newestMoved).toBe(false);
  });
});

describe("adminDocumentTitle", () => {
  it("prefixes the unread count in the locale's digits", () => {
    expect(adminDocumentTitle({ page: "سفارش‌ها", unread: 3, appName: "مدیریت پیدا", locale: "fa" })).toBe("(۳) سفارش‌ها · مدیریت پیدا");
    expect(adminDocumentTitle({ page: "Orders", unread: 3, appName: "Peyda Admin", locale: "en" })).toBe("(3) Orders · Peyda Admin");
  });

  it("has no prefix at 0 and caps at 99+", () => {
    expect(adminDocumentTitle({ page: "Orders", unread: 0, appName: "Peyda Admin", locale: "en" })).toBe("Orders · Peyda Admin");
    expect(adminDocumentTitle({ page: "Orders", unread: 150, appName: "Peyda Admin", locale: "en" })).toBe("(99+) Orders · Peyda Admin");
  });

  it("falls back to the app name when the page has no title", () => {
    expect(adminDocumentTitle({ page: undefined, unread: 2, appName: "Peyda Admin", locale: "en" })).toBe("(2) Peyda Admin");
  });
});
