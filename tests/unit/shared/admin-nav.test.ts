// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_NAV, ADMIN_NAV_COUNT_KEYS, ADMIN_NAV_COUNT_PERMISSIONS, ADMIN_NAV_GROUPS } from "~~/shared/constants/admin-nav";
import { PERMISSION_KEYS } from "~~/shared/constants/permissions";
import { currentNavItem, navCrumbKeys, visibleNavGroups } from "~~/shared/utils/admin-nav";

const root = join(__dirname, "../../..");
const locale = (name: string) => JSON.parse(readFileSync(join(root, "i18n/locales", `${name}.json`), "utf8")) as Record<string, unknown>;
const lookup = (tree: Record<string, unknown>, key: string) => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);

describe("admin nav config", () => {
  it("declares the Dashboard plus the 17 gated destinations", () => {
    expect(ADMIN_NAV).toHaveLength(18);
    expect(ADMIN_NAV.filter((item) => item.permission === null).map((item) => item.key)).toEqual(["dashboard"]);
  });

  it("registers each count key on exactly one item the count's permission opens; Reviews carries pendingReviews", () => {
    expect(ADMIN_NAV.find((item) => item.key === "reviews")?.countKey).toBe("pendingReviews");
    for (const key of ADMIN_NAV_COUNT_KEYS) {
      const owners = ADMIN_NAV.filter((item) => item.countKey === key);
      expect(owners, key).toHaveLength(1);
      expect(owners[0]!.permission, key).toBe(ADMIN_NAV_COUNT_PERMISSIONS[key]);
      for (const name of ["en", "fa"]) expect(lookup(locale(name), `admin.nav.counts.${key}`), `${name} ${key}`).toEqual(expect.any(String));
    }
  });

  it("has unique keys, routes and paths", () => {
    for (const field of ["key", "routeName", "path"] as const) {
      const values = ADMIN_NAV.map((item) => item[field]);
      expect(new Set(values).size, field).toBe(values.length);
    }
  });

  it("only requires permission keys that exist in the seeded catalog", () => {
    for (const item of ADMIN_NAV) {
      if (item.permission) expect(PERMISSION_KEYS as readonly string[]).toContain(item.permission);
    }
  });

  it("keeps the group order and puts every item in a declared group", () => {
    expect(ADMIN_NAV_GROUPS).toEqual(["dashboard", "catalog", "sales", "merchandising", "people", "system"]);
    for (const item of ADMIN_NAV) expect(ADMIN_NAV_GROUPS).toContain(item.group);
  });

  it("names routes by the page convention: admin-<segments> for /admin/<segments>", () => {
    for (const item of ADMIN_NAV) {
      const segments = item.path.split("/").filter(Boolean);
      expect(segments[0]).toBe("admin");
      expect(item.routeName, item.key).toBe(segments.join("-"));
    }
  });

  it("has a label in both languages for every group and item", () => {
    for (const name of ["en", "fa"]) {
      const messages = locale(name);
      for (const group of ADMIN_NAV_GROUPS) expect(typeof lookup(messages, `admin.nav.groups.${group}`), `${name} group ${group}`).toBe("string");
      for (const item of ADMIN_NAV) expect(typeof lookup(messages, item.labelKey), `${name} ${item.labelKey}`).toBe("string");
    }
  });
});

describe("visibleNavGroups", () => {
  const all = new Set(ADMIN_NAV.map((item) => item.routeName));
  const names = (groups: ReturnType<typeof visibleNavGroups>) => groups.flatMap((group) => group.items.map((item) => item.key));

  it("ships showing the Dashboard only when no feature page exists, with no other group", () => {
    const groups = visibleNavGroups(ADMIN_NAV, { permissions: [...PERMISSION_KEYS], availableRoutes: new Set(["admin"]) });
    expect(names(groups)).toEqual(["dashboard"]);
    expect(groups.map((group) => group.group)).toEqual(["dashboard"]);
  });

  it("shows an item when its page exists and the permission is held", () => {
    const groups = visibleNavGroups(ADMIN_NAV, { permissions: ["view-users"], availableRoutes: new Set(["admin", "admin-users"]) });
    expect(groups.map((group) => group.group)).toEqual(["dashboard", "people"]);
    expect(names(groups)).toEqual(["dashboard", "users"]);
  });

  it("hides an item whose permission is missing, and its group when nothing else is visible", () => {
    const groups = visibleNavGroups(ADMIN_NAV, { permissions: [], availableRoutes: all });
    expect(names(groups)).toEqual(["dashboard"]);
  });

  it("hides an item whose page is not built even when the permission is held", () => {
    const groups = visibleNavGroups(ADMIN_NAV, { permissions: ["manage-discounts"], availableRoutes: new Set(["admin"]) });
    expect(names(groups)).toEqual(["dashboard"]);
  });

  it("orders groups and items by the config", () => {
    const groups = visibleNavGroups(ADMIN_NAV, { permissions: [...PERMISSION_KEYS], availableRoutes: all });
    expect(groups.map((group) => group.group)).toEqual([...ADMIN_NAV_GROUPS]);
    expect(groups.find((group) => group.group === "catalog")!.items.map((item) => item.key)).toEqual([
      "products", "brands", "scent-notes", "occasions", "bottle-sizes", "import",
    ]);
  });
});

describe("currentNavItem and navCrumbKeys", () => {
  it("finds the item for a path in either locale, ignoring case and a trailing slash", () => {
    expect(currentNavItem(ADMIN_NAV, "/en/admin/roles/")?.key).toBe("roles");
    expect(currentNavItem(ADMIN_NAV, "/ADMIN/users")?.key).toBe("users");
    expect(currentNavItem(ADMIN_NAV, "/admin")?.key).toBe("dashboard");
  });

  it("matches a deeper page to its section", () => {
    expect(currentNavItem(ADMIN_NAV, "/admin/users/42/edit")?.key).toBe("users");
  });

  it("finds nothing for unknown paths", () => {
    expect(currentNavItem(ADMIN_NAV, "/admin/unknown")).toBeNull();
  });

  it("is a single crumb for the Dashboard and Group > Item otherwise", () => {
    const dashboard = ADMIN_NAV.find((item) => item.key === "dashboard")!;
    const users = ADMIN_NAV.find((item) => item.key === "users")!;
    expect(navCrumbKeys(dashboard)).toEqual(["admin.nav.items.dashboard"]);
    expect(navCrumbKeys(users)).toEqual(["admin.nav.groups.people", "admin.nav.items.users"]);
  });
});
