// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  BLOG_BODY_MAX_IMAGES,
  BLOG_BODY_MAX_PERFUME_CARDS,
  BLOG_BODY_MAX_VISIBLE_CHARS,
  blogBodySchema,
  extractBlogBodyMediaIds,
  extractBlogBodyPerfumeRefs,
  extractBlogBodyVisibleText,
  findBlankInlineImageAlts,
  hasBlogBodyVisibleContent,
  type BlogBodyDoc,
} from "../../../shared/schemas/blog-body";

const MEDIA_1 = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const MEDIA_2 = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const PERFUME_1 = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const PERFUME_2 = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";

const fullValidDoc: BlogBodyDoc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Winter Notes: Amber & Oud" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Cold weather rewards " },
        { type: "text", text: "warm", marks: [{ type: "bold" }] },
        { type: "text", text: " and " },
        { type: "text", text: "resinous", marks: [{ type: "italic" }] },
        { type: "text", text: " scents (50 < 100 ml). Explore " },
        { type: "text", text: "Royal Oud", marks: [{ type: "link", attrs: { kind: "perfume", perfumeId: PERFUME_1 } }] },
        { type: "text", text: ", browse " },
        { type: "text", text: "warm perfumes", marks: [{ type: "link", attrs: { kind: "shop", path: "/shop?temperature=warm" } }] },
        { type: "text", text: ", or read " },
        {
          type: "text",
          text: "Fragrantica",
          marks: [{ type: "bold" }, { type: "link", attrs: { kind: "external", href: "https://example.com/guide" } }],
        },
        { type: "text", text: "." },
      ],
    },
    { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Key takeaways" }] },
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Spray on pulse points" }] }] },
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Avoid rubbing wrists" }] }] },
      ],
    },
    {
      type: "orderedList",
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Test on paper first" }] }] },
      ],
    },
    {
      type: "blockquote",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Always wear a scent for 4 hours before deciding." }] },
        { type: "paragraph", content: [{ type: "text", text: "See ", }, { type: "text", text: "our second pick", marks: [{ type: "link", attrs: { kind: "perfume", perfumeId: PERFUME_2 } }] }] },
      ],
    },
    { type: "articleImage", attrs: { mediaObjectId: MEDIA_1, alt: "Amber bottle on stone", caption: "Warm resinous accord" } },
    { type: "articleImage", attrs: { mediaObjectId: MEDIA_2, alt: "" } },
    { type: "perfumeCard", attrs: { perfumeId: PERFUME_1 } },
  ],
};

describe("blogBodySchema — valid documents and extractors", () => {
  it("accepts a complete document with all allowed nodes, marks, typed links, and benign < / > text", () => {
    const parsed = blogBodySchema.safeParse(fullValidDoc);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toEqual(fullValidDoc);
  });

  it("extracts visible text, media IDs, perfume refs, and blank inline image alts", () => {
    const text = extractBlogBodyVisibleText(fullValidDoc);
    expect(text).toContain("Winter Notes: Amber & Oud");
    expect(text).toContain("50 < 100 ml");
    expect(text).toContain("Warm resinous accord");
    expect(text).not.toContain("Amber bottle on stone");
    expect(hasBlogBodyVisibleContent(fullValidDoc)).toBe(true);
    expect(hasBlogBodyVisibleContent({ type: "doc", content: [{ type: "paragraph" }] })).toBe(false);

    expect(extractBlogBodyMediaIds(fullValidDoc)).toEqual([MEDIA_1, MEDIA_2]);
    expect(findBlankInlineImageAlts(fullValidDoc)).toEqual([MEDIA_2]);
    expect(extractBlogBodyPerfumeRefs(fullValidDoc)).toEqual({
      cardPerfumeIds: [PERFUME_1],
      linkPerfumeIds: [PERFUME_1, PERFUME_2],
      allPerfumeIds: [PERFUME_1, PERFUME_2],
    });
  });
});

describe("blogBodySchema — XSS, malformed nodes, disallowed nesting, URLs, and caps", () => {
  const cases: Array<[string, unknown]> = [
    ["empty content array", { type: "doc", content: [] }],
    ["extra root key", { type: "doc", attrs: {}, content: [{ type: "paragraph" }] }],
    ["disallowed script node", { type: "doc", content: [{ type: "script", text: "alert(1)" }] }],
    ["disallowed image node", { type: "doc", content: [{ type: "image", attrs: { src: "https://x.test/a.png" } }] }],
    ["disallowed codeBlock node", { type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "x" }] }] }],
    ["disallowed hardBreak inside paragraph", { type: "doc", content: [{ type: "paragraph", content: [{ type: "hardBreak" }] }] }],
    ["heading level 1", { type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "H1" }] }] }],
    ["heading level 4", { type: "doc", content: [{ type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "H4" }] }] }],
    [
      "bold mark inside heading",
      { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "No marks", marks: [{ type: "bold" }] }] }] },
    ],
    [
      "link mark inside heading",
      {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 3 },
            content: [{ type: "text", text: "No link", marks: [{ type: "link", attrs: { kind: "shop", path: "/shop" } }] }],
          },
        ],
      },
    ],
    [
      "disallowed underline mark",
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "underline" }] }] }] },
    ],
    [
      "duplicate bold marks on one text node",
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "bold" }, { type: "bold" }] }] }] },
    ],
    [
      "orderedList with start attr",
      { type: "doc", content: [{ type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] }] },
    ],
    [
      "bulletList with extra attr",
      { type: "doc", content: [{ type: "bulletList", attrs: { tight: true }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] }] },
    ],
    [
      "paragraph with style/textAlign attr",
      { type: "doc", content: [{ type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "hi" }] }] },
    ],
    [
      "articleImage nested inside blockquote",
      { type: "doc", content: [{ type: "blockquote", content: [{ type: "articleImage", attrs: { mediaObjectId: MEDIA_1, alt: "a" } }] }] },
    ],
    [
      "perfumeCard nested inside blockquote",
      { type: "doc", content: [{ type: "blockquote", content: [{ type: "perfumeCard", attrs: { perfumeId: PERFUME_1 } }] }] },
    ],
    [
      "bulletList nested inside blockquote",
      {
        type: "doc",
        content: [
          {
            type: "blockquote",
            content: [{ type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph" }] }] }],
          },
        ],
      },
    ],
    [
      "perfumeCard nested inside listItem",
      {
        type: "doc",
        content: [{ type: "bulletList", content: [{ type: "listItem", content: [{ type: "perfumeCard", attrs: { perfumeId: PERFUME_1 } }] }] }],
      },
    ],
    [
      "javascript: external link",
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "click", marks: [{ type: "link", attrs: { kind: "external", href: "javascript:alert(1)" } }] }],
          },
        ],
      },
    ],
    [
      "protocol-relative external link",
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "click", marks: [{ type: "link", attrs: { kind: "external", href: "//evil.com" } }] }],
          },
        ],
      },
    ],
    [
      "extra target attribute on link mark",
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "click",
                marks: [{ type: "link", attrs: { kind: "external", href: "https://example.com", target: "_blank" } }],
              },
            ],
          },
        ],
      },
    ],
    [
      "shop link with /en locale prefix",
      {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "shop", marks: [{ type: "link", attrs: { kind: "shop", path: "/en/shop" } }] }] }],
      },
    ],
    [
      "shop link pointing to /admin",
      {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "admin", marks: [{ type: "link", attrs: { kind: "shop", path: "/admin" } }] }] }],
      },
    ],
    [
      "perfume link with non-UUID id",
      {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "p", marks: [{ type: "link", attrs: { kind: "perfume", perfumeId: "royal-oud" } }] }] }],
      },
    ],
    [
      "articleImage with alt over 150 chars",
      { type: "doc", content: [{ type: "articleImage", attrs: { mediaObjectId: MEDIA_1, alt: "a".repeat(151) } }] },
    ],
    [
      "articleImage with caption over 200 chars",
      { type: "doc", content: [{ type: "articleImage", attrs: { mediaObjectId: MEDIA_1, alt: "ok", caption: "c".repeat(201) } }] },
    ],
    [
      "duplicate perfumeCard perfumeId in one locale",
      {
        type: "doc",
        content: [
          { type: "perfumeCard", attrs: { perfumeId: PERFUME_1 } },
          { type: "perfumeCard", attrs: { perfumeId: PERFUME_1 } },
        ],
      },
    ],
  ];

  it.each(cases)("rejects %s", (_label, payload) => {
    expect(blogBodySchema.safeParse(payload).success).toBe(false);
  });

  it("enforces max 20 inline images per locale", () => {
    const makeImages = (count: number) => ({
      type: "doc",
      content: Array.from({ length: count }, () => ({
        type: "articleImage",
        attrs: { mediaObjectId: randomUUID(), alt: "img" },
      })),
    });
    expect(blogBodySchema.safeParse(makeImages(BLOG_BODY_MAX_IMAGES)).success).toBe(true);
    expect(blogBodySchema.safeParse(makeImages(BLOG_BODY_MAX_IMAGES + 1)).success).toBe(false);
  });

  it("enforces max 10 unique inline Perfume cards per locale", () => {
    const makeCards = (count: number) => ({
      type: "doc",
      content: Array.from({ length: count }, () => ({
        type: "perfumeCard",
        attrs: { perfumeId: randomUUID() },
      })),
    });
    expect(blogBodySchema.safeParse(makeCards(BLOG_BODY_MAX_PERFUME_CARDS)).success).toBe(true);
    expect(blogBodySchema.safeParse(makeCards(BLOG_BODY_MAX_PERFUME_CARDS + 1)).success).toBe(false);
  });

  it("enforces 50,000 visible characters and 256 KiB serialized JSON limits", () => {
    const exactChars = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a".repeat(BLOG_BODY_MAX_VISIBLE_CHARS) }] }] };
    expect(blogBodySchema.safeParse(exactChars).success).toBe(true);

    const tooManyChars = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a".repeat(BLOG_BODY_MAX_VISIBLE_CHARS + 1) }] }] };
    expect(blogBodySchema.safeParse(tooManyChars).success).toBe(false);

    // 4,500 short paragraphs (< 50,000 visible chars) easily exceed 256 KiB of JSON overhead.
    const tooLargeJson = {
      type: "doc",
      content: Array.from({ length: 4_500 }, () => ({ type: "paragraph", content: [{ type: "text", text: "abcdefghij" }] })),
    };
    expect(blogBodySchema.safeParse(tooLargeJson).success).toBe(false);
  });
});
