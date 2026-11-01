// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ADMIN_NAV_COUNT_PERMISSIONS } from "~~/shared/constants/admin-nav";
import { DASHBOARD_MODULES, DASHBOARD_MODULE_LIMIT, NEEDS_ATTENTION_ROWS, dashboardModule, needsAttentionRowPermission } from "~~/shared/constants/dashboard-modules";
import { MODULE_RANGE_KEYS } from "~~/shared/constants/analytics";
import type { PermissionKey } from "~~/shared/constants/permissions";
import { dashboardPreferencesSchema, needsAttentionModuleSchema } from "~~/shared/schemas/admin-dashboard";
import { defaultLayout, isModuleVisible, layoutSpans, mergeHiddenEntries, moveEntry, repairLayout, sameLayout, validateArrangement, visibleEntries, type DashboardLayoutEntry } from "~~/shared/utils/dashboard-layout";

const has = (...keys: string[]) => (key: PermissionKey) => keys.includes(key);

describe("the module registry", () => {
  it("starts with Needs attention, first in the default layout, full width, no ranges", () => {
    expect(DASHBOARD_MODULES[0]).toMatchObject({ key: "needs-attention", permission: null, defaultWidth: "full", ranges: [], defaultRange: null, inDefaultLayout: true });
    expect(dashboardModule("needs-attention")).toBe(DASHBOARD_MODULES[0]);
    expect(dashboardModule("nope")).toBeUndefined();
  });

  it("is consistent: unique keys, a default width among the allowed ones, ranges among the six, within the cap", () => {
    expect(new Set(DASHBOARD_MODULES.map((module) => module.key)).size).toBe(DASHBOARD_MODULES.length);
    expect(DASHBOARD_MODULES.length).toBeLessThanOrEqual(DASHBOARD_MODULE_LIMIT);
    for (const module of DASHBOARD_MODULES) {
      expect(module.widths).toContain(module.defaultWidth);
      for (const range of module.ranges) expect(MODULE_RANGE_KEYS).toContain(range);
      if (module.ranges.length > 0) expect(module.ranges).toContain(module.defaultRange);
    }
  });

  it("gates each Needs attention row by the view key of the page it links to, the same as that page's badge", () => {
    expect(NEEDS_ATTENTION_ROWS.map((row) => [row.key, needsAttentionRowPermission(row)])).toEqual([
      ["payments-needing-review", "view-payment-reconciliation"],
      ["refunds-awaiting-completion", "view-orders"],
      ["paid-orders-awaiting-processing", "view-orders"],
      ["cancellation-requests", "review-cancellation-requests"],
      ["reviews-awaiting-moderation", "moderate-reviews"],
      ["contact-messages", "manage-shop-content"],
    ]);
    for (const row of NEEDS_ATTENTION_ROWS) expect(needsAttentionRowPermission(row)).toBe(ADMIN_NAV_COUNT_PERMISSIONS[row.navCountKey]);
  });
});

describe("the twelve modules", () => {
  it("registers each once, with its one permission, and keeps New accounts, Wallet and Discounts & promotions out of the default layout", () => {
    expect(DASHBOARD_MODULES).toHaveLength(12);
    expect(new Set(DASHBOARD_MODULES.map((module) => module.key)).size).toBe(12);
    const permissionOf = (key: string) => dashboardModule(key)!.permission;
    expect(permissionOf("top-perfumes")).toBe("view-orders");
    expect(permissionOf("customers")).toBe("view-orders");
    expect(permissionOf("new-accounts")).toBe("view-users");
    expect(permissionOf("cancellations")).toBe("review-cancellation-requests");
    expect(permissionOf("wallet")).toBe("view-wallet-transactions");
    expect(permissionOf("discounts-promotions")).toBe("manage-discounts");
    expect(permissionOf("reviews")).toBe("moderate-reviews");
    expect(DASHBOARD_MODULES.filter((module) => !module.inDefaultLayout).map((module) => module.key)).toEqual(["new-accounts", "wallet", "discounts-promotions"]);
    expect(dashboardModule("top-perfumes")).toMatchObject({ widths: ["half", "full"], defaultWidth: "half", defaultRange: "last-30-days" });
    expect(dashboardModule("reviews")).toMatchObject({ widths: ["third", "half", "full"], defaultWidth: "half" });
    expect(dashboardModule("new-accounts")).toMatchObject({ defaultWidth: "third" });
  });
});

describe("module visibility and the default layout", () => {
  it("shows Needs attention when any one row is allowed, and nothing when none is", () => {
    for (const row of NEEDS_ATTENTION_ROWS) expect(isModuleVisible("needs-attention", has(needsAttentionRowPermission(row)))).toBe(true);
    expect(isModuleVisible("needs-attention", has("manage-brands"))).toBe(false);
    expect(isModuleVisible("unknown", has("view-orders"))).toBe(false);
  });

  it("gives every admin the default list with the hidden modules skipped", () => {
    expect(defaultLayout()).toEqual([
      { key: "needs-attention", width: "full", fill: false },
      { key: "sales-summary", width: "third", fill: false },
      { key: "order-pipeline", width: "third", fill: false },
      { key: "payment-health", width: "third", fill: false },
      { key: "sales-trend", width: "full", fill: false },
      { key: "top-perfumes", width: "half", fill: false },
      { key: "customers", width: "half", fill: false },
      { key: "cancellations", width: "half", fill: false },
      { key: "reviews", width: "half", fill: false },
    ]);
    expect(visibleEntries(defaultLayout(), has("moderate-reviews"))).toEqual([
      { key: "needs-attention", width: "full", fill: false },
      { key: "reviews", width: "half", fill: false },
    ]);
    expect(visibleEntries(defaultLayout(), has("view-orders")).map((entry) => entry.key)).toEqual(["needs-attention", "sales-summary", "order-pipeline", "payment-health", "sales-trend", "top-perfumes", "customers"]);
    expect(visibleEntries(defaultLayout(), has("manage-brands"))).toEqual([]);
  });
});

describe("repairLayout", () => {
  const doc = (modules: unknown[]) => ({ version: 1, modules });

  it("keeps a good document as it is", () => {
    expect(repairLayout(doc([{ key: "needs-attention", width: "half", fill: true }]))).toEqual([{ key: "needs-attention", width: "half", fill: true }]);
  });

  it("drops unknown keys, keeps the first duplicate and resets a width the module does not offer", () => {
    expect(repairLayout(doc([{ key: "gone", width: "half", fill: false }, { key: "needs-attention", width: "huge", fill: true }, { key: "needs-attention", width: "third", fill: false }]))).toEqual([
      { key: "needs-attention", width: "full", fill: true },
    ]);
  });

  it("adds Needs attention first with its default width when it is missing", () => {
    expect(repairLayout(doc([]))).toEqual([{ key: "needs-attention", width: "full", fill: false }]);
  });

  it.each([null, undefined, "x", 3, {}, { version: 2, modules: [] }, { version: 1, modules: "no" }, { version: 1 }])("repairs %j to the default layout", (stored) => {
    expect(repairLayout(stored)).toEqual(defaultLayout());
  });

  it("treats a non-boolean Fill as off and a non-object entry as nothing", () => {
    expect(repairLayout(doc([null, "x", { key: "needs-attention", width: "third", fill: "yes" }]))).toEqual([{ key: "needs-attention", width: "third", fill: false }]);
  });
});

describe("the response schemas", () => {
  it("accept what the API returns", () => {
    expect(dashboardPreferencesSchema.safeParse({ modules: [{ key: "needs-attention", width: "full", fill: false }], isDefault: true, ranges: {}, chartStyle: "soft", arrangementUpdatedAt: null, pickerModules: ["needs-attention"] }).success).toBe(true);
    expect(needsAttentionModuleSchema.safeParse({ rows: [{ key: "contact-messages", count: 2, oldestAt: "2026-10-25T10:00:00.000Z" }] }).success).toBe(true);
    expect(needsAttentionModuleSchema.safeParse({ rows: [{ key: "bogus", count: 2, oldestAt: null }] }).success).toBe(false);
  });
});

const entry = (key: string, width: DashboardLayoutEntry["width"] = "half", fill = false): DashboardLayoutEntry => ({ key, width, fill });
const ATTENTION = entry("needs-attention", "full");
const ALL = has("view-orders", "moderate-reviews", "view-users", "view-wallet-transactions", "review-cancellation-requests", "manage-discounts");

describe("validateArrangement (the strict save check)", () => {
  const reason = (raw: unknown, who = ALL) => {
    const checked = validateArrangement(raw, who);
    return checked.ok ? null : checked.reason;
  };

  it("accepts the default layout and a customised one", () => {
    expect(validateArrangement(defaultLayout(), ALL)).toEqual({ ok: true, entries: defaultLayout() });
    expect(reason([ATTENTION, entry("reviews", "full", true), entry("sales-summary", "third")])).toBeNull();
  });

  it.each([
    ["an unknown key", [ATTENTION, entry("nope")], "unknown_key"],
    ["a duplicate", [ATTENTION, entry("reviews"), entry("reviews")], "duplicate"],
    ["a width the module does not allow", [ATTENTION, entry("sales-trend", "third")], "width_not_allowed"],
    ["a width that is not a width", [ATTENTION, { key: "reviews", width: "huge", fill: false }], "width_not_allowed"],
    ["Needs attention missing", [entry("reviews")], "needs_attention_first"],
    ["Needs attention not first", [entry("reviews"), ATTENTION], "needs_attention_first"],
    ["a range on an entry (the draft never carries ranges)", [ATTENTION, { key: "reviews", width: "half", fill: false, range: "today" }], "unknown_field"],
    ["a Fill that is not a boolean", [ATTENTION, { key: "reviews", width: "half", fill: "yes" }], "bad_entry"],
    ["an entry that is not an object", [ATTENTION, "reviews"], "bad_entry"],
    ["something that is not a list", { modules: [] }, "not_a_list"],
  ])("rejects %s", (_name, raw, expected) => {
    expect(reason(raw)).toBe(expected);
  });

  it("rejects more than twelve entries", () => {
    expect(reason(Array.from({ length: DASHBOARD_MODULE_LIMIT + 1 }, () => ATTENTION))).toBe("too_many");
  });

  it("lets an admin who sees no Needs attention row omit it, but not put it anywhere but first", () => {
    const noRows = has("moderate-reviews", "view-users");
    expect(isModuleVisible("needs-attention", has("manage-brands"))).toBe(false);
    expect(reason([entry("reviews")], has("manage-brands"))).toBeNull();
    expect(reason([entry("reviews"), ATTENTION], noRows)).toBe("needs_attention_first");
  });
});

describe("mergeHiddenEntries", () => {
  const who = has("view-orders", "moderate-reviews");
  const stored = [ATTENTION, entry("wallet", "third", true), entry("reviews"), entry("sales-trend", "full"), entry("discounts-promotions")];

  it("puts the hidden modules after the visible ones, in their stored order, with their stored width and Fill", () => {
    const submitted = [ATTENTION, entry("sales-trend", "half"), entry("reviews", "full")];
    expect(mergeHiddenEntries(submitted, stored, who)).toEqual([ATTENTION, entry("sales-trend", "half"), entry("reviews", "full"), entry("wallet", "third", true), entry("discounts-promotions")]);
  });

  it("keeps a submitted module whose permission was just removed as hidden, at the end", () => {
    const submitted = [ATTENTION, entry("reviews"), entry("new-accounts", "third")];
    expect(mergeHiddenEntries(submitted, [ATTENTION, entry("reviews")], who).map((e) => e.key)).toEqual(["needs-attention", "reviews", "new-accounts"]);
  });

  it("keeps Needs attention first even when the admin sees none of its rows", () => {
    const merged = mergeHiddenEntries([entry("new-accounts", "third")], [ATTENTION, entry("sales-summary", "third"), entry("new-accounts", "third")], has("view-users"));
    expect(merged.map((e) => e.key)).toEqual(["needs-attention", "new-accounts", "sales-summary"]);
  });

  it("stores nothing hidden when nothing was stored", () => {
    expect(mergeHiddenEntries([ATTENTION, entry("reviews")], [], who)).toEqual([ATTENTION, entry("reviews")]);
  });
});

describe("layoutSpans (Fill packing)", () => {
  const w = (width: DashboardLayoutEntry["width"], fill = false) => ({ width, fill });

  it("is the plain 2 / 3 / 6 on desktop and 1 / 1 / 2 on tablets when nothing fills", () => {
    const list = [w("full"), w("third"), w("third"), w("third"), w("half"), w("half")];
    expect(layoutSpans(list, 6)).toEqual([6, 2, 2, 2, 3, 3]);
    expect(layoutSpans(list, 2)).toEqual([2, 1, 1, 1, 1, 1]);
  });

  it("gives a row's gap to its Fill module (a third followed by a full-width module grows to the full row)", () => {
    expect(layoutSpans([w("third", true), w("full")], 6)).toEqual([6, 6]);
  });

  it("splits the gap evenly between Fill modules, with the remainder going to the last", () => {
    // 2 + 2 leaves 2 columns; two Fill modules take one each.
    expect(layoutSpans([w("third", true), w("third", true)], 6)).toEqual([3, 3]);
    // 3 + 2 leaves 1 column; the last Fill module takes the remainder.
    expect(layoutSpans([w("half", true), w("third", true)], 6)).toEqual([3, 3]);
    // 2 leaves 4 columns across three Fill modules: 1 each, the remainder of 1 to the last.
    expect(layoutSpans([w("third", true), w("third", true), w("third", true)], 6)).toEqual([2, 2, 2]);
    expect(layoutSpans([w("third", true)], 6)).toEqual([6]);
  });

  it("closes the last row too, and never fills a row that is full or has no Fill module", () => {
    expect(layoutSpans([w("full"), w("half"), w("third", true)], 6)).toEqual([6, 3, 3]);
    expect(layoutSpans([w("half"), w("half", true)], 6)).toEqual([3, 3]);
    expect(layoutSpans([w("half"), w("third")], 6)).toEqual([3, 2]);
  });

  it("fills the tablet grid too: a lone third or half fills its row", () => {
    expect(layoutSpans([w("full"), w("third", true), w("full")], 2)).toEqual([2, 2, 2]);
    expect(layoutSpans([w("third", true), w("half"), w("half", true)], 2)).toEqual([1, 1, 2]);
  });

  it("returns nothing for an empty list", () => {
    expect(layoutSpans([], 6)).toEqual([]);
  });
});

describe("moveEntry", () => {
  const list = [ATTENTION, entry("sales-summary"), entry("sales-trend"), entry("reviews")];
  const keys = (entries: readonly DashboardLayoutEntry[]) => entries.map((e) => e.key);

  it("moves a module earlier, later, to the start and to the end, reporting its new 1-based position", () => {
    expect(moveEntry(list, "reviews", "earlier")).toMatchObject({ position: 3 });
    expect(keys(moveEntry(list, "reviews", "earlier")!.entries)).toEqual(["needs-attention", "sales-summary", "reviews", "sales-trend"]);
    expect(keys(moveEntry(list, "sales-summary", "later")!.entries)).toEqual(["needs-attention", "sales-trend", "sales-summary", "reviews"]);
    expect(keys(moveEntry(list, "reviews", "start")!.entries)).toEqual(["needs-attention", "reviews", "sales-summary", "sales-trend"]);
    expect(moveEntry(list, "sales-summary", "end")).toMatchObject({ position: 4 });
  });

  it("never moves before Needs attention, never moves it, and reports nothing when nothing changes", () => {
    expect(moveEntry(list, "sales-summary", "earlier")).toBeNull();
    expect(moveEntry(list, "sales-summary", "start")).toBeNull();
    expect(moveEntry(list, "reviews", "later")).toBeNull();
    expect(moveEntry(list, "needs-attention", "later")).toBeNull();
    expect(moveEntry(list, "nope", "later")).toBeNull();
  });

  it("does not change the list it was given", () => {
    const before = keys(list);
    moveEntry(list, "reviews", "start");
    expect(keys(list)).toEqual(before);
  });
});

describe("sameLayout", () => {
  it("compares order, width and Fill", () => {
    expect(sameLayout(defaultLayout(), defaultLayout())).toBe(true);
    expect(sameLayout([entry("a", "half")], [entry("a", "half", true)])).toBe(false);
    expect(sameLayout([ATTENTION], [])).toBe(false);
  });
});
