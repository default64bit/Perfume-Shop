// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PERMISSION_GROUP_IDS,
  PERMISSION_GROUP_OF,
  PERMISSION_GROUPS,
  PERMISSION_PREREQUISITES,
  permissionGroupHintKey,
  permissionGroupLabelKey,
  permissionHintKey,
  permissionLabelKey,
} from "~~/shared/constants/permission-catalog";
import { PERMISSION_KEYS, type PermissionKey } from "~~/shared/constants/permissions";
import { allowGroup, clearGroup, missingPrerequisites, neededBy, prerequisiteClosure, withPrerequisites } from "~~/shared/utils/permission-prerequisites";

const root = join(__dirname, "../../..");
const locale = (name: string) => JSON.parse(readFileSync(join(root, "i18n/locales", `${name}.json`), "utf8")) as Record<string, unknown>;
const lookup = (tree: Record<string, unknown>, key: string) => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);
const keys = (...list: PermissionKey[]) => new Set(list);
const sorted = (list: Iterable<string>) => [...list].sort();

describe("permission catalog completeness", () => {
  it("has 40 keys in 8 groups, each key in exactly one group", () => {
    expect(PERMISSION_KEYS).toHaveLength(40);
    expect(PERMISSION_GROUP_IDS).toHaveLength(8);
    expect(PERMISSION_GROUPS.map((group) => group.id)).toEqual([...PERMISSION_GROUP_IDS]);
    const grouped = PERMISSION_GROUPS.flatMap((group) => group.keys);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(sorted(grouped)).toEqual(sorted(PERMISSION_KEYS));
    for (const key of PERMISSION_KEYS) expect(PERMISSION_GROUP_OF[key], `${key} has no group`).toBeDefined();
  });

  it("makes a prerequisite decision for every key, with real keys, and no cycle; only the two refund permissions cross a group", () => {
    const crossGroup: string[] = [];
    expect(sorted(Object.keys(PERMISSION_PREREQUISITES))).toEqual(sorted(PERMISSION_KEYS));
    for (const key of PERMISSION_KEYS) {
      for (const needed of PERMISSION_PREREQUISITES[key]) {
        expect(PERMISSION_KEYS, `${key} needs an unknown key ${needed}`).toContain(needed);
        if (PERMISSION_GROUP_OF[needed] !== PERMISSION_GROUP_OF[key]) crossGroup.push(`${key} -> ${needed}`);
      }
      expect(prerequisiteClosure(key), `${key} is its own prerequisite`).not.toContain(key);
    }
    expect(crossGroup).toEqual(["issue-refunds -> view-orders", "view-refund-destinations -> view-orders"]);
  });

  for (const name of ["en", "fa"]) {
    it(`has a label and a hint in ${name} for every key and group, and nothing else`, () => {
      const tree = locale(name);
      for (const key of PERMISSION_KEYS) {
        for (const message of [permissionLabelKey(key), permissionHintKey(key)]) expect(lookup(tree, message), `${name} ${message}`).toEqual(expect.stringMatching(/\S/));
      }
      for (const id of PERMISSION_GROUP_IDS) {
        for (const message of [permissionGroupLabelKey(id), permissionGroupHintKey(id)]) expect(lookup(tree, message), `${name} ${message}`).toEqual(expect.stringMatching(/\S/));
      }
      const permissions = lookup(tree, "admin.permissions") as { groups: Record<string, unknown>; keys: Record<string, unknown> };
      expect(Object.keys(permissions.keys)).toHaveLength(PERMISSION_KEYS.length);
      expect(sorted(Object.keys(permissions.groups))).toEqual(sorted(PERMISSION_GROUP_IDS));
    });
  }

  it("keeps the English and Persian labels distinct from the raw key", () => {
    for (const name of ["en", "fa"]) for (const key of PERMISSION_KEYS) expect(lookup(locale(name), permissionLabelKey(key))).not.toBe(key);
  });
});

describe("prerequisite closure", () => {
  it("is transitive: Change prices needs Edit products and View products", () => {
    expect(sorted(prerequisiteClosure("manage-product-prices"))).toEqual(["edit-products", "view-products"]);
    expect(prerequisiteClosure("view-products")).toEqual([]);
    expect(prerequisiteClosure("manage-brands")).toEqual([]);
  });

  it("switching Import catalog on switches View products on, and View products stays while it is needed", () => {
    expect(sorted(withPrerequisites(keys("import-catalog")))).toEqual(["import-catalog", "view-products"]);
    expect(prerequisiteClosure("import-catalog")).toEqual(["view-products"]);
    expect(sorted(neededBy("view-products", keys("view-products", "import-catalog")))).toEqual(["import-catalog"]);
  });

  it("adds every prerequisite to a selection, and nothing else", () => {
    expect(sorted(withPrerequisites(keys("manage-product-prices")))).toEqual(["edit-products", "manage-product-prices", "view-products"]);
    expect(sorted(withPrerequisites(keys("adjust-wallets", "manage-brands")))).toEqual(["adjust-wallets", "manage-brands", "view-wallets"]);
    expect(withPrerequisites([]).size).toBe(0);
  });

  it("matches the accepted map of the roles spec", () => {
    const direct = (list: PermissionKey[], needs: PermissionKey) => list.forEach((key) => expect(PERMISSION_PREREQUISITES[key]).toEqual([needs]));
    direct(["create-users", "edit-users", "disable-users", "promote-admins", "demote-admins"], "view-users");
    direct(["manage-roles"], "view-roles");
    direct(["create-products", "edit-products", "publish-products", "archive-products", "manage-product-availability"], "view-products");
    direct(["manage-product-prices", "manage-product-images"], "edit-products");
    direct(["import-catalog"], "view-products");
    direct(["manage-order-fulfillment", "review-cancellation-requests", "issue-refunds", "view-refund-destinations"], "view-orders");
    direct(["view-wallet-transactions", "adjust-wallets"], "view-wallets");
    direct(["resolve-payment-reconciliation"], "view-payment-reconciliation");
    direct(["manage-delivery-settings", "manage-gift-wrap-settings"], "view-shop-settings");
    const withNone: PermissionKey[] = ["manage-bottle-sizes", "manage-brands", "manage-scent-notes", "manage-occasions", "manage-discounts", "moderate-reviews", "manage-shop-content", "manage-blog", "view-audit-log"];
    withNone.forEach((key) => expect(PERMISSION_PREREQUISITES[key]).toEqual([]));
  });
});

describe("needed by", () => {
  it("names the selected keys that need a key, directly or through another", () => {
    const selected = keys("view-products", "edit-products", "manage-product-prices", "manage-brands");
    expect(sorted(neededBy("view-products", selected))).toEqual(["edit-products", "manage-product-prices"]);
    expect(sorted(neededBy("edit-products", selected))).toEqual(["manage-product-prices"]);
    expect(neededBy("manage-product-prices", selected)).toEqual([]);
    expect(neededBy("manage-brands", selected)).toEqual([]);
  });

  it("ignores keys that are not selected, and the key itself", () => {
    expect(neededBy("view-products", keys("view-products"))).toEqual([]);
    expect(neededBy("view-products", keys("create-products"))).toEqual(["create-products"]);
    expect(neededBy("view-products", [])).toEqual([]);
  });
});

describe("missing prerequisites", () => {
  it("lists each held key with each direct prerequisite it lacks", () => {
    expect(missingPrerequisites(keys("manage-product-prices"))).toEqual([{ key: "manage-product-prices", needs: "edit-products" }]);
    expect(missingPrerequisites(keys("edit-products", "adjust-wallets"))).toEqual([
      { key: "edit-products", needs: "view-products" },
      { key: "adjust-wallets", needs: "view-wallets" },
    ]);
  });

  it("is empty for a complete role", () => {
    expect(missingPrerequisites(withPrerequisites(keys("manage-product-prices", "adjust-wallets")))).toEqual([]);
    expect(missingPrerequisites(PERMISSION_KEYS)).toEqual([]);
    expect(missingPrerequisites([])).toEqual([]);
  });
});

describe("allow and clear a group", () => {
  it("allows every key of the group, and what they need from other groups", () => {
    expect(sorted(allowGroup(keys("manage-brands"), "roles"))).toEqual(["manage-brands", "manage-roles", "view-roles"]);
    expect(allowGroup([], "money").has("view-orders")).toBe(true); // Refunds needs View orders
    expect(allowGroup([], "money").has("manage-order-fulfillment")).toBe(false);
  });

  it("clears the group's keys", () => {
    const selected = keys("view-products", "edit-products", "manage-product-prices", "manage-brands");
    expect(sorted(clearGroup(selected, "products"))).toEqual(["manage-brands"]);
  });

  it("keeps a group key that another group still needs", () => {
    // Refunds (Payments and wallets) needs View orders: clearing Orders keeps it, and removes the rest of Orders.
    const selected = keys("view-orders", "manage-order-fulfillment", "issue-refunds", "view-wallets");
    expect(sorted(clearGroup(selected, "orders"))).toEqual(["issue-refunds", "view-orders", "view-wallets"]);
    // With Refunds gone too, nothing needs View orders any more.
    expect(sorted(clearGroup(clearGroup(selected, "money"), "orders"))).toEqual([]);
  });

  it("clearing a group leaves other groups' selections and their own prerequisites alone", () => {
    const selected = withPrerequisites(keys("manage-product-prices", "adjust-wallets", "manage-discounts"));
    expect(sorted(clearGroup(selected, "money"))).toEqual(["edit-products", "manage-discounts", "manage-product-prices", "view-products"]);
    expect(clearGroup(new Set(), "users").size).toBe(0);
  });
});
