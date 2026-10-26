// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isValidSlug, slugFromName, SLUG_MAX_LENGTH } from "../../../shared/utils/slug";

describe("isValidSlug", () => {
  it("accepts lower-case words joined by single hyphens", () => {
    for (const slug of ["oud", "oud-royal", "no-5", "a1-b2-c3"]) expect(isValidSlug(slug), slug).toBe(true);
  });

  it("rejects everything the database check rejects, and anything over 120 characters", () => {
    for (const slug of ["", "Oud", "oud royal", "oud_royal", "-oud", "oud-", "oud--royal", "عود", "oud/royal"]) expect(isValidSlug(slug), slug).toBe(false);
    expect(isValidSlug("a".repeat(SLUG_MAX_LENGTH))).toBe(true);
    expect(isValidSlug("a".repeat(SLUG_MAX_LENGTH + 1))).toBe(false);
  });
});

describe("slugFromName", () => {
  it("builds a slug from the English name", () => {
    expect(slugFromName("Oud Royal")).toBe("oud-royal");
    expect(slugFromName("  Chanel  N°5 — Eau de Parfum! ")).toBe("chanel-n-5-eau-de-parfum");
    expect(slugFromName("Café Noir")).toBe("cafe-noir");
  });

  it("is empty when the name has nothing usable", () => {
    for (const name of ["", "   ", "عود", "—!?"]) expect(slugFromName(name), name).toBe("");
  });

  it("never exceeds the limit and never ends in a hyphen", () => {
    const slug = slugFromName(`${"word ".repeat(60)}end`);
    expect(slug.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(slug.endsWith("-")).toBe(false);
    expect(isValidSlug(slug)).toBe(true);
  });

  it("always yields a valid slug or an empty string", () => {
    for (const name of ["A", "a b", "x--y", "100% Pure", "  --  "]) {
      const slug = slugFromName(name);
      expect(slug === "" || isValidSlug(slug), name).toBe(true);
    }
  });
});
