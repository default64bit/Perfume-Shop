// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PREREQUISITES, PREREQUISITE_RECORDS, prerequisiteMessageKey } from "../../../shared/constants/admin-prerequisites";
import { PERMISSION_KEYS } from "../../../shared/constants/permissions";

const locale = (name: string) => JSON.parse(readFileSync(join(__dirname, "../../../i18n/locales", `${name}.json`), "utf8")) as Record<string, unknown>;
const lookup = (tree: Record<string, unknown>, key: string) => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);

describe("the prerequisite map", () => {
  it("declares the Products prerequisites in order: brand, scent note, occasion, enabled bottle size", () => {
    expect(PREREQUISITE_RECORDS).toEqual(["products"]);
    expect(PREREQUISITES.products.permission).toBe("view-products");
    expect(PREREQUISITES.products.items.map((item) => item.key)).toEqual(["brand", "scent-note", "occasion", "bottle-size"]);
  });

  it("opens a create dialog for the three records and goes to the Bottle sizes page for the size", () => {
    const [brand, note, occasion, size] = PREREQUISITES.products.items;
    expect(brand!.action).toEqual({ type: "dialog", dialog: "brand" });
    expect(note!.action).toEqual({ type: "dialog", dialog: "scent-note" });
    expect(occasion!.action).toEqual({ type: "dialog", dialog: "occasion" });
    expect(size!.action).toEqual({ type: "route", path: "/admin/bottle-sizes" });
  });

  it("names, for every item, the permission needed to create it, and only existing permission keys", () => {
    for (const item of PREREQUISITES.products.items) expect(PERMISSION_KEYS as readonly string[], item.key).toContain(item.createPermission);
    expect(PREREQUISITES.products.items.map((item) => item.createPermission)).toEqual(["manage-brands", "manage-scent-notes", "manage-occasions", "manage-bottle-sizes"]);
  });

  it("has labels and the 'ask an admin' text in both languages for every item", () => {
    for (const name of ["en", "fa"]) {
      const messages = locale(name);
      for (const item of PREREQUISITES.products.items) {
        for (const suffix of ["label", "askAdmin", "action"]) expect(typeof lookup(messages, `admin.setup.items.${prerequisiteMessageKey(item.key)}.${suffix}`), `${name} ${item.key} ${suffix}`).toBe("string");
      }
    }
  });
});
