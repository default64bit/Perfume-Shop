// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { InboxItem } from "~~/shared/schemas/admin-notifications";
import { alertFloor, compareAlertCursors, isNotificationsPagePath, latestCursor, parseStoredCursor, planAlerts, serializeCursor, shouldFetchNew } from "~~/shared/utils/admin-live-alerts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (minute: number, n = minute) => ({ createdAt: `2026-11-07T10:${String(minute).padStart(2, "0")}:00.000Z`, id: id(n) });
const item = (minute: number, extra: Partial<InboxItem> = {}): InboxItem => ({ ...at(minute), type: "order.awaiting_processing", tokens: ["1", "100"], link: "/admin/orders", resolvedAt: null, read: false, ...extra });

describe("cursors", () => {
  it("orders by time, then by id", () => {
    expect(compareAlertCursors(at(1), at(2))).toBeLessThan(0);
    expect(compareAlertCursors({ ...at(1), id: id(2) }, { ...at(1), id: id(1) })).toBeGreaterThan(0);
    expect(compareAlertCursors(at(1), at(1))).toBe(0);
  });
  it("picks the latest and ignores missing ones", () => {
    expect(latestCursor(null, at(3), undefined, at(2))).toEqual(at(3));
    expect(latestCursor(null)).toBeNull();
  });
  it("round-trips a stored marker and rejects garbage", () => {
    expect(parseStoredCursor(serializeCursor(at(5)))).toEqual(at(5));
    expect(parseStoredCursor("nope")).toBeNull();
    expect(parseStoredCursor(null)).toBeNull();
  });
});

describe("baseline and the shared marker", () => {
  it("the floor is the latest of baseline, shared marker and the tab's own memory", () => {
    expect(alertFloor({ baseline: at(1), stored: at(4), local: at(2) })).toEqual(at(4));
    expect(alertFloor({ baseline: null, stored: null, local: null })).toBeNull();
  });
  it("fetches only when the newest item is past the floor", () => {
    expect(shouldFetchNew(at(3), at(3))).toBe(false);
    expect(shouldFetchNew(at(2), at(3))).toBe(false);
    expect(shouldFetchNew(at(4), at(3))).toBe(true);
    expect(shouldFetchNew(at(1), null)).toBe(true);
    expect(shouldFetchNew(null, at(3))).toBe(false);
  });
  it("another tab that already alerted leaves nothing for this one", () => {
    const floor = alertFloor({ baseline: at(1), stored: at(5), local: null });
    expect(shouldFetchNew(at(5), floor)).toBe(false);
    expect(planAlerts({ items: [item(5), item(3)], floor, onNotificationsPage: false }).alert).toBe(false);
  });
});

describe("planAlerts", () => {
  const floor = at(1);
  it("one toast per item for one or two, oldest first", () => {
    const one = planAlerts({ items: [item(2)], floor, onNotificationsPage: false });
    expect(one).toMatchObject({ toasts: "each", count: 1, alert: true, advanceTo: at(2) });
    const two = planAlerts({ items: [item(3), item(2)], floor, onNotificationsPage: false });
    expect(two.toasts).toBe("each");
    expect(two.items.map((i) => i.createdAt)).toEqual([at(2).createdAt, at(3).createdAt]);
    expect(two.advanceTo).toEqual(at(3));
  });
  it("one summary for three or more, using the server total when the answer was cut short", () => {
    expect(planAlerts({ items: [item(2), item(3), item(4)], floor, onNotificationsPage: false })).toMatchObject({ toasts: "summary", count: 3 });
    expect(planAlerts({ items: [item(2), item(3), item(4)], total: 27, floor, onNotificationsPage: false }).count).toBe(27);
  });
  it("never alerts an item resolved before it was seen, or one at or before the floor", () => {
    const plan = planAlerts({ items: [item(3, { resolvedAt: "2026-11-07T10:03:30.000Z" }), item(1), item(0)], floor, onNotificationsPage: false });
    expect(plan).toMatchObject({ toasts: "none", alert: false, advanceTo: null, items: [] });
  });
  it("counts only the unresolved ones of a mixed batch", () => {
    const plan = planAlerts({ items: [item(2), item(3, { resolvedAt: "2026-11-07T10:03:30.000Z" })], floor, onNotificationsPage: false });
    expect(plan).toMatchObject({ toasts: "each", count: 1 });
  });
  it("everything is new when there is no floor", () => {
    expect(planAlerts({ items: [item(0)], floor: null, onNotificationsPage: false }).alert).toBe(true);
  });
  it("on the Notifications page: no toast, but the sound and bell still fire", () => {
    expect(planAlerts({ items: [item(2), item(3), item(4)], floor, onNotificationsPage: true })).toMatchObject({ toasts: "none", alert: true, count: 3 });
  });
});

describe("isNotificationsPagePath", () => {
  it("matches the page in both locales only", () => {
    expect(["/admin/notifications", "/en/admin/notifications", "/en/admin/notifications/"].every(isNotificationsPagePath)).toBe(true);
    expect(["/admin", "/admin/account/notifications", "/en/admin/orders"].some(isNotificationsPagePath)).toBe(false);
  });
});
