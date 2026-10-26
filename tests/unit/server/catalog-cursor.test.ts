// @vitest-environment node
import { describe, expect, it } from "vitest";
import { decodeCatalogCursor, encodeCatalogCursor } from "~~/server/utils/catalog-cursor";

const stamp = "2026-10-01T10:20:30.123456Z";

describe("catalog cursor", () => {
  it("round-trips the sort key and slug for a date-keyed sort", () => {
    const token = encodeCatalogCursor({ sort: "newest", keys: [stamp], slug: "oud-royal" });
    expect(decodeCatalogCursor(token, "newest")).toEqual({ keys: [stamp], slug: "oud-royal" });
  });

  it("round-trips an integer price key for the price sorts", () => {
    for (const sort of ["cheapest", "expensive"] as const) {
      const token = encodeCatalogCursor({ sort, keys: [310000], slug: "a" });
      expect(decodeCatalogCursor(token, sort)).toEqual({ keys: [310000], slug: "a" });
    }
  });

  it("is opaque and URL-safe", () => {
    const token = encodeCatalogCursor({ sort: "oldest", keys: [stamp], slug: "گل رز" });
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token).not.toContain("oldest");
    expect(decodeCatalogCursor(token, "oldest")).toEqual({ keys: [stamp], slug: "گل رز" });
  });

  it("rejects a cursor issued for another sort", () => {
    const token = encodeCatalogCursor({ sort: "cheapest", keys: [5], slug: "a" });
    expect(decodeCatalogCursor(token, "newest")).toBeNull();
    expect(decodeCatalogCursor(token, "expensive")).toBeNull();
  });

  it("rejects malformed tokens", () => {
    const make = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    for (const bad of [
      "",
      "not base64 !!",
      "e30", // {}
      make({ v: 2, s: "newest", k: [stamp], l: "a" }),
      make({ v: 1, s: "newest", k: [5], l: "a" }), // numeric key for a date sort
      make({ v: 1, s: "cheapest", k: ["5"], l: "a" }), // string key for a price sort
      make({ v: 1, s: "cheapest", k: [-1], l: "a" }),
      make({ v: 1, s: "cheapest", k: [1.5], l: "a" }),
      make({ v: 1, s: "newest", k: ["not a timestamp"], l: "a" }),
      make({ v: 1, s: "newest", k: stamp, l: "a" }), // a bare key, not a list
      make({ v: 1, s: "newest", k: [stamp, stamp], l: "a" }), // too many keys,
      make({ v: 1, s: "newest", k: [stamp], l: "" }),
      make({ v: 1, s: "newest", k: [stamp] }),
      "x".repeat(2000),
    ]) {
      expect(decodeCatalogCursor(bad, "newest"), String(bad).slice(0, 30)).toBeNull();
    }
    expect(decodeCatalogCursor(make({ v: 1, s: "cheapest", k: ["5"], l: "a" }), "cheapest")).toBeNull();
  });

  it("round-trips the composite key of a ranking sort: score, latest event, publication time", () => {
    for (const sort of ["popular", "bestseller", "suggested"] as const) {
      const keys = [12, "1970-01-01T00:00:00.000000Z", stamp];
      const token = encodeCatalogCursor({ sort, keys, slug: "a" });
      expect(decodeCatalogCursor(token, sort)).toEqual({ keys, slug: "a" });
    }
  });

  it("rejects ranking cursors with a missing, extra or mistyped key", () => {
    const make = (keys: unknown) => Buffer.from(JSON.stringify({ v: 1, s: "popular", k: keys, l: "a" })).toString("base64url");
    for (const bad of [[12], [12, stamp], ["12", stamp, stamp], [-1, stamp, stamp], [1.5, stamp, stamp], [12, "nope", stamp], [12, stamp, 5], [12, stamp, stamp, stamp]]) {
      expect(decodeCatalogCursor(make(bad), "popular"), JSON.stringify(bad)).toBeNull();
    }
  });

  it("keeps a ranking cursor bound to its own sort", () => {
    const token = encodeCatalogCursor({ sort: "popular", keys: [1, stamp, stamp], slug: "a" });
    expect(decodeCatalogCursor(token, "bestseller")).toBeNull();
    expect(decodeCatalogCursor(token, "newest")).toBeNull();
  });
});
