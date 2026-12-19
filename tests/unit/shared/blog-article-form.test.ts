// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AdminBlogArticleDetail } from "~~/shared/schemas/admin-blog";
import {
  blogFormFromDetail,
  blogMissingFields,
  blogPayloadFromForm,
  blogSeoSnippet,
  emptyBlogArticleForm,
} from "~~/shared/utils/blog-article-form";

const ID_COVER = "11111111-1111-4111-8111-111111111111";
const ID_CAT = "22222222-2222-4222-8222-222222222222";
const ID_INLINE = "33333333-3333-4333-8333-333333333333";

const validBody = {
  type: "doc" as const,
  content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: "Sample body text." }] }],
};

describe("blog-article-form", () => {
  it("maps empty form to null payload fields and reports all required publish fields", () => {
    const form = emptyBlogArticleForm();
    expect(blogPayloadFromForm(form)).toMatchObject({
      slug: null,
      categoryId: null,
      coverMediaObjectId: null,
      titleFa: null,
      titleEn: null,
      bodyFa: null,
      bodyEn: null,
    });
    expect(blogMissingFields(form, "fa")).toEqual([
      "slug",
      "categoryId",
      "coverMediaObjectId",
      "title",
      "shortDescription",
      "coverAlt",
      "body",
    ]);
  });

  it("clears missing fields for one locale independently while keeping the sibling incomplete", () => {
    const form = emptyBlogArticleForm();
    form.slug = "autumn-guide";
    form.categoryId = ID_CAT;
    form.cover = { mediaObjectId: ID_COVER, previewUrl: "/preview/cover" };
    form.fa.title = "راهنمای عطر پاییزی";
    form.fa.shortDescription = "یک توضیح کوتاه کامل و استاندارد برای راهنمای انتخاب عطر پاییزی.";
    form.fa.coverAlt = "بطری عطر پاییزی";
    form.fa.body = validBody;

    expect(blogMissingFields(form, "fa")).toEqual([]);
    expect(blogMissingFields(form, "en")).toEqual(["title", "shortDescription", "coverAlt", "body"]);
  });

  it("flags blank inline image alt text in readiness checklist", () => {
    const form = emptyBlogArticleForm();
    form.slug = "autumn-guide";
    form.categoryId = ID_CAT;
    form.cover = { mediaObjectId: ID_COVER, previewUrl: "/preview/cover" };
    form.en.title = "Autumn guide";
    form.en.shortDescription = "A complete short description of at least twenty characters.";
    form.en.coverAlt = "Autumn bottle";
    form.en.body = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
        { type: "articleImage", attrs: { mediaObjectId: ID_INLINE, alt: "   " } },
      ],
    };

    expect(blogMissingFields(form, "en")).toEqual(["inlineImageAlt"]);
  });

  it("computes SEO snippet fallbacks and canonical locale paths", () => {
    const form = emptyBlogArticleForm();
    form.slug = "oud-guide";
    form.fa.title = "راهنمای عود";
    form.fa.shortDescription = "توضیح کوتاه راهنمای عود برای جستجو.";
    form.en.title = "Oud guide";
    form.en.seoTitle = "Best Oud Perfumes";
    form.en.shortDescription = "Fallback short description.";
    form.en.metaDescription = "Custom meta description for search.";

    expect(blogSeoSnippet(form, "fa")).toEqual({
      title: "راهنمای عود",
      description: "توضیح کوتاه راهنمای عود برای جستجو.",
      path: "/blog/oud-guide",
    });
    expect(blogSeoSnippet(form, "en")).toEqual({
      title: "Best Oud Perfumes",
      description: "Custom meta description for search.",
      path: "/en/blog/oud-guide",
    });
  });

  it("hydrates form state from AdminBlogArticleDetail", () => {
    const detail: AdminBlogArticleDetail = {
      id: "44444444-4444-4444-8444-444444444444",
      slug: "oud-guide",
      categoryId: ID_CAT,
      coverMediaObjectId: ID_COVER,
      everPublished: true,
      statusFa: "published",
      titleFa: "عود",
      shortDescriptionFa: "توضیح کوتاه",
      seoTitleFa: null,
      metaDescriptionFa: null,
      coverAltFa: "تصویر",
      bodyFa: validBody,
      publishedAtFa: "2026-01-01T00:00:00.000Z",
      contentUpdatedAtFa: "2026-01-01T00:00:00.000Z",
      statusEn: "draft",
      titleEn: null,
      shortDescriptionEn: null,
      seoTitleEn: null,
      metaDescriptionEn: null,
      coverAltEn: null,
      bodyEn: null,
      publishedAtEn: null,
      contentUpdatedAtEn: null,
      historicalSlugs: ["old-oud"],
      media: {
        [ID_COVER]: {
          id: ID_COVER,
          bucket: "public",
          url: "/_media/blog/cover.webp",
          width: 1200,
          height: 800,
          mimeType: "image/webp",
          byteSize: 42000,
        },
      },
      perfumes: {},
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };

    const hydrated = blogFormFromDetail(detail);
    expect(hydrated.slug).toBe("oud-guide");
    expect(hydrated.cover).toEqual({
      mediaObjectId: ID_COVER,
      previewUrl: "/_media/blog/cover.webp",
      width: 1200,
      height: 800,
    });
    expect(hydrated.fa.title).toBe("عود");
    expect(hydrated.en.title).toBe("");
  });
});
