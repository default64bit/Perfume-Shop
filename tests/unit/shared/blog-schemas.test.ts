// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  adminBlogArticleCreateSchema,
  adminBlogArticleLocaleActionSchema,
  adminBlogArticlesQuerySchema,
  adminBlogArticleUpdateSchema,
  adminBlogCategoryInputSchema,
  missingBlogPublishFields,
  type BlogPublishCheckInput,
} from "../../../shared/schemas/admin-blog";
import { publicBlogArticlesQuerySchema } from "../../../shared/schemas/blog-public";

const UUID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const NOW = "2026-12-19T10:00:00.000Z";
const validBody = { type: "doc" as const, content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: "Guide body text." }] }] };

describe("blog public and admin Zod schemas", () => {
  it("parses public blog listing queries with safe defaults and rejects bad category slugs", () => {
    expect(publicBlogArticlesQuerySchema.parse({})).toEqual({ locale: "fa", category: undefined, page: 1 });
    expect(publicBlogArticlesQuerySchema.parse({ locale: "en", category: "buying-guides", page: "2" })).toEqual({
      locale: "en",
      category: "buying-guides",
      page: 2,
    });
    expect(publicBlogArticlesQuerySchema.safeParse({ category: "Bad_Slug" }).success).toBe(false);
    expect(publicBlogArticlesQuerySchema.safeParse({ page: "0" }).success).toBe(false);
  });

  it("validates admin category input", () => {
    expect(adminBlogCategoryInputSchema.parse({ nameFa: " راهنما ", nameEn: " Guides ", slug: "guides" })).toEqual({
      nameFa: "راهنما",
      nameEn: "Guides",
      slug: "guides",
    });
    expect(adminBlogCategoryInputSchema.safeParse({ nameFa: "", nameEn: "Guides", slug: "guides" }).success).toBe(false);
    expect(adminBlogCategoryInputSchema.safeParse({ nameFa: "راهنما", nameEn: "Guides", slug: "Invalid_Slug" }).success).toBe(false);
  });

  it("requires at least one title on article create/update and updatedAt on update/publish", () => {
    expect(adminBlogArticleCreateSchema.safeParse({ titleFa: "   ", titleEn: "" }).success).toBe(false);
    expect(adminBlogArticleCreateSchema.safeParse({ titleFa: "راهنمای عطر" }).success).toBe(true);
    expect(adminBlogArticleUpdateSchema.safeParse({ titleEn: "Guide" }).success).toBe(false);
    expect(adminBlogArticleUpdateSchema.safeParse({ titleEn: "Guide", updatedAt: NOW, bodyEn: validBody }).success).toBe(true);
    expect(adminBlogArticleLocaleActionSchema.safeParse({ locale: "fa", updatedAt: NOW }).success).toBe(true);
    expect(adminBlogArticlesQuerySchema.parse({ status: "missing_translation", category: UUID })).toMatchObject({
      status: "missing_translation",
      category: UUID,
      page: 1,
    });
  });

  it("reports every missing publish-readiness field per locale independently", () => {
    const empty: BlogPublishCheckInput = {
      slug: null,
      categoryId: null,
      coverMediaObjectId: null,
      titleFa: null,
      shortDescriptionFa: null,
      coverAltFa: null,
      bodyFa: null,
      titleEn: "Winter Guide",
      shortDescriptionEn: "Too short",
      coverAltEn: "Cover",
      bodyEn: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Hello" }] },
          { type: "articleImage", attrs: { mediaObjectId: UUID, alt: "   " } },
        ],
      },
    };
    expect(missingBlogPublishFields(empty, "fa")).toEqual(["slug", "categoryId", "coverMediaObjectId", "title", "shortDescription", "coverAlt", "body"]);
    expect(missingBlogPublishFields(empty, "en")).toEqual(["slug", "categoryId", "coverMediaObjectId", "shortDescription", "inlineImageAlt"]);

    const readyEn: BlogPublishCheckInput = {
      ...empty,
      slug: "winter-guide",
      categoryId: UUID,
      coverMediaObjectId: UUID,
      shortDescriptionEn: "A complete twenty-plus character summary for the English article.",
      bodyEn: validBody,
    };
    expect(missingBlogPublishFields(readyEn, "en")).toEqual([]);
    expect(missingBlogPublishFields(readyEn, "fa")).toEqual(["title", "shortDescription", "coverAlt", "body"]);
  });
});
