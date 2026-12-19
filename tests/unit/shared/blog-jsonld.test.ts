// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  blogArticleAlternates,
  blogPathAlternates,
  buildBlogBreadcrumbJsonLd,
  buildBlogPostingJsonLd,
  serializeJsonLd,
} from "../../../shared/utils/blog-jsonld";

const baseInput = {
  title: "Winter Perfume Guide",
  shortDescription: "How to choose warm winter perfumes.",
  seoTitle: null,
  metaDescription: null,
  categoryName: "Buying Guides",
  cover: { url: "https://media.shop.test/images/cover.webp", width: 1600, height: 900 },
  publishedAt: "2026-12-10T08:00:00.000Z",
  contentUpdatedAt: "2026-12-15T11:30:00.000Z",
  locale: "en" as const,
  url: "https://shop.test/en/blog/winter-perfume-guide",
  origin: "https://shop.test/",
};

describe("buildBlogPostingJsonLd", () => {
  it("builds BlogPosting with Peyda Organization author/publisher, fallback SEO fields, and both dates", () => {
    const ld = buildBlogPostingJsonLd(baseInput);
    expect(ld).toEqual({
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: "Winter Perfume Guide",
      description: "How to choose warm winter perfumes.",
      image: { "@type": "ImageObject", url: "https://media.shop.test/images/cover.webp", width: 1600, height: 900 },
      datePublished: "2026-12-10T08:00:00.000Z",
      dateModified: "2026-12-15T11:30:00.000Z",
      inLanguage: "en",
      articleSection: "Buying Guides",
      author: { "@type": "Organization", name: "Peyda", url: "https://shop.test" },
      publisher: { "@type": "Organization", name: "Peyda", url: "https://shop.test" },
      mainEntityOfPage: { "@type": "WebPage", "@id": "https://shop.test/en/blog/winter-perfume-guide" },
      url: "https://shop.test/en/blog/winter-perfume-guide",
    });
  });

  it("uses seoTitle/metaDescription when provided, localizes Peyda for fa, and supports publisher logo", () => {
    const ld = buildBlogPostingJsonLd({
      ...baseInput,
      locale: "fa",
      seoTitle: "راهنمای سئو عطر زمستانی",
      metaDescription: "توضیح متای اختصاصی",
      url: "https://shop.test/blog/winter-perfume-guide",
      logoUrl: "https://shop.test/logo.png",
    });
    expect(ld).toMatchObject({
      headline: "راهنمای سئو عطر زمستانی",
      description: "توضیح متای اختصاصی",
      inLanguage: "fa-IR",
      author: { "@type": "Organization", name: "پیدا", url: "https://shop.test" },
      publisher: {
        "@type": "Organization",
        name: "پیدا",
        url: "https://shop.test",
        logo: { "@type": "ImageObject", url: "https://shop.test/logo.png" },
      },
    });
  });
});

describe("buildBlogBreadcrumbJsonLd and serializeJsonLd", () => {
  it("builds 1-indexed BreadcrumbList items", () => {
    const ld = buildBlogBreadcrumbJsonLd([
      { name: "Home", item: "https://shop.test/en" },
      { name: "Blog", item: "https://shop.test/en/blog" },
      { name: "Buying Guides", item: "https://shop.test/en/blog/category/buying-guides" },
      { name: "Winter Perfume Guide" },
    ]);
    expect(ld).toEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://shop.test/en" },
        { "@type": "ListItem", position: 2, name: "Blog", item: "https://shop.test/en/blog" },
        { "@type": "ListItem", position: 3, name: "Buying Guides", item: "https://shop.test/en/blog/category/buying-guides" },
        { "@type": "ListItem", position: 4, name: "Winter Perfume Guide" },
      ],
    });
  });

  it("escapes < as \\u003c so editorial text cannot break out of a script tag", () => {
    const raw = serializeJsonLd(buildBlogPostingJsonLd({ ...baseInput, title: "</script><script>alert(1)</script>" }));
    expect(raw).not.toContain("<");
    expect(raw).toContain("\\u003c/script>");
    expect(JSON.parse(raw).headline).toBe("</script><script>alert(1)</script>");
  });
});

describe("blogArticleAlternates and blogPathAlternates", () => {
  it("emits reciprocal alternates only when sibling locale is published", () => {
    expect(blogArticleAlternates("winter-guide", "https://shop.test/", false)).toEqual([]);
    expect(blogArticleAlternates("winter-guide", "https://shop.test/", true)).toEqual([
      { hreflang: "fa-IR", href: "https://shop.test/blog/winter-guide" },
      { hreflang: "en", href: "https://shop.test/en/blog/winter-guide" },
      { hreflang: "x-default", href: "https://shop.test/blog/winter-guide" },
    ]);
  });

  it("emits reciprocal alternates for listing and category paths", () => {
    expect(blogPathAlternates("/blog/category/buying-guides", "https://shop.test/")).toEqual([
      { hreflang: "fa-IR", href: "https://shop.test/blog/category/buying-guides" },
      { hreflang: "en", href: "https://shop.test/en/blog/category/buying-guides" },
      { hreflang: "x-default", href: "https://shop.test/blog/category/buying-guides" },
    ]);
  });
});
