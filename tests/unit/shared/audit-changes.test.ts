// @vitest-environment node
import { describe, expect, it } from "vitest";
import { changeRows } from "~~/shared/utils/audit-changes";

describe("changeRows", () => {
  it("turns { field: { from, to } } into one before/after row per field", () => {
    expect(changeRows({ deliveryFeeToman: { from: 50000, to: 60000 }, revision: { from: 1, to: 2 } })).toEqual([
      { kind: "change", field: "deliveryFeeToman", from: 50000, to: 60000 },
      { kind: "change", field: "revision", from: 1, to: 2 },
    ]);
  });

  it("turns sibling old and new objects into one row per key", () => {
    expect(changeRows({ old: { name: "A", slug: "a" }, new: { name: "B" }, revision: 2 })).toEqual([
      { kind: "change", field: "name", from: "A", to: "B" },
      { kind: "change", field: "slug", from: "a", to: undefined },
      { kind: "value", field: "revision", value: 2 },
    ]);
  });

  it("turns a map of { from, to } objects into one row per entry", () => {
    expect(changeRows({ changes: { a: { from: 1, to: 2 }, b: { from: null, to: 3 } } })).toEqual([
      { kind: "change", field: "changes", key: "a", from: 1, to: 2 },
      { kind: "change", field: "changes", key: "b", from: null, to: 3 },
    ]);
  });

  it("turns added and removed arrays into one row per entry", () => {
    expect(changeRows({ added: ["view-orders", "view-users"], removed: ["manage-roles"] })).toEqual([
      { kind: "added", field: "added", value: "view-orders" },
      { kind: "added", field: "added", value: "view-users" },
      { kind: "removed", field: "removed", value: "manage-roles" },
    ]);
  });

  it("reads other arrays, scalars and nested objects as one row each", () => {
    expect(changeRows({ sections: ["a", "b"], amountToman: 5, ok: true, nested: { x: 1 } })).toEqual([
      { kind: "value", field: "sections", value: "a, b" },
      { kind: "value", field: "amountToman", value: 5 },
      { kind: "value", field: "ok", value: true },
      { kind: "value", field: "nested", value: '{"x":1}' },
    ]);
  });

  it("gives no rows for null, undefined, {} and non-objects", () => {
    for (const empty of [null, undefined, {}, "text", 3, []]) expect(changeRows(empty)).toEqual([]);
  });

  it("gives one row per perfume for a 14-entry price map", () => {
    const prices = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`perfume-${i}`, { from: 100 + i, to: 200 + i }]));
    expect(changeRows({ prices })).toHaveLength(14);
  });
});
