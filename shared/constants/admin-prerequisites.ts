import type { PermissionKey } from "./permissions";

/**
 * Setup checklists (admin-setup-checklist spec): for each creatable record type, what should exist
 * before the first record is created. It is guidance only: the checklist never blocks creating the
 * record and the server validates every reference itself.
 *
 * To add the next entry (for example the shop-settings checkout warning), declare its prerequisites
 * here, give each a label under `admin.setup.items.<key>`, and show `AdminSetupChecklist` in that
 * page's empty state. Add an entry only when the record's own spec states a prerequisite.
 */
export const PREREQUISITE_RECORDS = ["products"] as const;
export type PrerequisiteRecord = (typeof PREREQUISITE_RECORDS)[number];

export type PrerequisiteKey = "brand" | "scent-note" | "occasion" | "bottle-size";
export type PrerequisiteAction = { type: "dialog"; dialog: "brand" | "scent-note" | "occasion" } | { type: "route"; path: string };

export interface Prerequisite {
  key: PrerequisiteKey;
  /** The permission that lets an admin create it; without it the item is shown as plain text. */
  createPermission: PermissionKey;
  action: PrerequisiteAction;
}

export const PREREQUISITES: Record<PrerequisiteRecord, { /** The page's own permission: it gates the status endpoint. */ permission: PermissionKey; items: Prerequisite[] }> = {
  products: {
    permission: "view-products",
    items: [
      { key: "brand", createPermission: "manage-brands", action: { type: "dialog", dialog: "brand" } },
      { key: "scent-note", createPermission: "manage-scent-notes", action: { type: "dialog", dialog: "scent-note" } },
      { key: "occasion", createPermission: "manage-occasions", action: { type: "dialog", dialog: "occasion" } },
      { key: "bottle-size", createPermission: "manage-bottle-sizes", action: { type: "route", path: "/admin/bottle-sizes" } },
    ],
  },
};

/** The i18n key segment of an item (`scent-note` is `scentNote`), under `admin.setup.items`. */
export const prerequisiteMessageKey = (key: PrerequisiteKey) => key.replace(/-(\w)/g, (_, char: string) => char.toUpperCase());

/** The status endpoint's answer: whether each prerequisite is met. */
export interface PrerequisiteStatus {
  record: PrerequisiteRecord;
  items: { key: PrerequisiteKey; met: boolean }[];
}
