// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ADMIN_NAV_COUNT_PERMISSIONS } from "~~/shared/constants/admin-nav";
import { DASHBOARD_MODULES, DASHBOARD_MODULE_LIMIT, NEEDS_ATTENTION_ROWS, dashboardModule, needsAttentionRowPermission } from "~~/shared/constants/dashboard-modules";
import { MODULE_RANGE_KEYS } from "~~/shared/constants/analytics";
import type { PermissionKey } from "~~/shared/constants/permissions";
import { dashboardPreferencesSchema, needsAttentionModuleSchema } from "~~/shared/schemas/admin-dashboard";
import { defaultLayout, isModuleVisible, repairLayout, visibleEntries } from "~~/shared/utils/dashboard-layout";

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
