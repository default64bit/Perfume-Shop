// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { BlogInlineTextNode } from "~~/shared/schemas/blog-body";
import { groupInlineRuns, resolveInlineLink } from "~~/shared/utils/blog-body-runs";

const PERFUME_A = "11111111-1111-4111-8111-111111111111";
const PERFUME_ARCHIVED = "22222222-2222-4222-8222-222222222222";

describe("groupInlineRuns", () => {
  it("groups adjacent text runs sharing an identical link mark into one link segment", () => {
    const nodes: BlogInlineTextNode[] = [
      { type: "text", text: "See " },
      {
        type: "text",
        text: "Oud ",
        marks: [{ type: "link", attrs: { kind: "perfume", perfumeId: PERFUME_A } }],
      },
      {
        type: "text",
        text: "Royal",
        marks: [
          { type: "bold" },
          { type: "link", attrs: { kind: "perfume", perfumeId: PERFUME_A } },
        ],
      },
      {
        type: "text",
        text: " Eau de Parfum",
        marks: [
          { type: "italic" },
          { type: "link", attrs: { kind: "perfume", perfumeId: PERFUME_A } },
        ],
      },
      { type: "text", text: " today." },
    ];

    const grouped = groupInlineRuns(nodes);
    expect(grouped).toEqual([
      { type: "text", run: { text: "See ", bold: false, italic: false } },
      {
        type: "link",
        attrs: { kind: "perfume", perfumeId: PERFUME_A },
        runs: [
          { text: "Oud ", bold: false, italic: false },
          { text: "Royal", bold: true, italic: false },
          { text: " Eau de Parfum", bold: false, italic: true },
        ],
      },
      { type: "text", run: { text: " today.", bold: false, italic: false } },
    ]);
  });

  it("keeps adjacent links with different targets as separate segments", () => {
    const nodes: BlogInlineTextNode[] = [
      { type: "text", text: "Shop", marks: [{ type: "link", attrs: { kind: "shop", path: "/shop" } }] },
      { type: "text", text: "External", marks: [{ type: "link", attrs: { kind: "external", href: "https://example.com" } }] },
    ];
    const grouped = groupInlineRuns(nodes);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]!.type).toBe("link");
    expect(grouped[1]!.type).toBe("link");
  });
});

describe("resolveInlineLink", () => {
  const perfumes = { [PERFUME_A]: { slug: "oud-royal" } };

  it("resolves live perfume links to canonical localized routes and degrades archived perfumes to null", () => {
    expect(resolveInlineLink({ kind: "perfume", perfumeId: PERFUME_A }, "fa", perfumes)).toEqual({
      kind: "internal",
      to: "/perfume/oud-royal",
    });
    expect(resolveInlineLink({ kind: "perfume", perfumeId: PERFUME_A }, "en", perfumes)).toEqual({
      kind: "internal",
      to: "/en/perfume/oud-royal",
    });
    expect(resolveInlineLink({ kind: "perfume", perfumeId: PERFUME_ARCHIVED }, "fa", perfumes)).toBeNull();
  });

  it("resolves shop links with locale prefix and external links as external href", () => {
    expect(resolveInlineLink({ kind: "shop", path: "/shop?gender=women" }, "en", perfumes)).toEqual({
      kind: "internal",
      to: "/en/shop?gender=women",
    });
    expect(resolveInlineLink({ kind: "external", href: "https://example.com" }, "fa", perfumes)).toEqual({
      kind: "external",
      href: "https://example.com",
    });
  });
});
