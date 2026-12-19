// @vitest-environment node
import sharp from "sharp";
import { beforeEach, expect, it } from "vitest";
import {
  createAdminBlogArticle,
  createAdminBlogCategory,
  deleteAdminBlogArticle,
  publishAdminBlogArticle,
  unpublishAdminBlogArticle,
  updateAdminBlogArticle,
  updateAdminBlogCategory,
} from "../../server/services/admin-blog.service";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import { getPublicBlogArticle, listPublicBlogArticles } from "../../server/services/public-blog.service";
import { getSiteInfo } from "../../server/services/site-info.service";
import { createBlogPageCache } from "../../server/utils/blog-page-cache";
import { registerBlogPageCacheEvictor } from "../../server/utils/blog-page-cache-eviction";
import { resolveBlogRedirect } from "../../server/utils/blog-redirect";
import { buildSitemapUrls } from "../../server/utils/sitemap-urls";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

const jpeg = () => sharp({ create: { width: 800, height: 600, channels: 3, background: "indigo" } }).jpeg().toBuffer();

const docWith = (text: string, extras: unknown[] = []) => ({
  type: "doc" as const,
  content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text }] }, ...(extras as never[])],
});

dbSuite("public blog reads, site-info, 301 redirects, cache eviction, and sitemap", () => {
  const fx = useCatalogFixtures();
  let storage: MemoryStorage;
  let adminId: string;

  const adminDeps = () => ({ db: fx.db, storage, mediaBaseUrl: MEDIA_BASE });
  const ctx = () => ({ actorUserId: adminId });
  const uploadBlog = async () => (await uploadStagedImage({ db: fx.db, storage }, { userId: adminId }, { purpose: "blog", body: await jpeg() })).id;

  beforeEach(async () => {
    storage = new MemoryStorage();
    adminId = await fx.user();
  });

  it("paginates 19 items on page 1 and 18 on page 2+, filters categories, and updates site-info.hasBlogArticles per locale", async () => {
    // Initially empty
    expect((await getSiteInfo({ db: fx.db })).hasBlogArticles).toEqual({ fa: false, en: false });

    const cat = await createAdminBlogCategory(adminDeps(), ctx(), { nameFa: "راهنما", nameEn: "Guides", slug: "guides" });
    const emptyCat = await createAdminBlogCategory(adminDeps(), ctx(), { nameFa: "خالی", nameEn: "Empty", slug: "empty-cat" });

    // Create and publish 21 Persian articles (only 1 also published in English)
    for (let i = 1; i <= 21; i += 1) {
      const cover = await uploadBlog();
      const created = await createAdminBlogArticle(adminDeps(), ctx(), {
        slug: `article-${i}`,
        categoryId: cat.id,
        coverMediaObjectId: cover,
        titleFa: `مقاله شماره ${i}`,
        shortDescriptionFa: `توضیح کوتاه فارسی بیش از بیست کاراکتر برای مقاله شماره ${i}.`,
        seoTitleFa: null,
        metaDescriptionFa: null,
        coverAltFa: `کاور ${i}`,
        bodyFa: docWith(`متن مقاله ${i}`),
        titleEn: `Article ${i}`,
        shortDescriptionEn: `A twenty-plus character English summary for article number ${i}.`,
        seoTitleEn: null,
        metaDescriptionEn: null,
        coverAltEn: `Cover ${i}`,
        bodyEn: docWith(`English body ${i}`),
      });
      const pubFa = await publishAdminBlogArticle(adminDeps(), ctx(), created.id, { locale: "fa", updatedAt: created.updatedAt });
      if (i === 1) {
        await publishAdminBlogArticle(adminDeps(), ctx(), created.id, { locale: "en", updatedAt: pubFa.updatedAt });
      }
    }

    expect((await getSiteInfo({ db: fx.db })).hasBlogArticles).toEqual({ fa: true, en: true });

    const p1 = await listPublicBlogArticles({ db: fx.db, mediaBaseUrl: MEDIA_BASE }, { locale: "fa", page: 1 });
    expect(p1.items).toHaveLength(19);
    expect(p1.total).toBe(21);
    expect(p1.totalPages).toBe(2);
    expect(p1.categories.map((c) => c.slug)).toEqual(["guides"]);

    const p2 = await listPublicBlogArticles({ db: fx.db, mediaBaseUrl: MEDIA_BASE }, { locale: "fa", page: 2 });
    expect(p2.items).toHaveLength(2);
    expect(p2.totalPages).toBe(2);

    // Valid category with 0 published articles returns 200 with empty items
    const emptyRes = await listPublicBlogArticles({ db: fx.db, mediaBaseUrl: MEDIA_BASE }, { locale: "en", category: emptyCat.slug, page: 1 });
    expect(emptyRes.items).toEqual([]);
    expect(emptyRes.activeCategory).toEqual({ id: emptyCat.id, slug: "empty-cat", name: "Empty" });

    // Unknown category slug throws 404
    await expect(
      listPublicBlogArticles({ db: fx.db, mediaBaseUrl: MEDIA_BASE }, { locale: "fa", category: "does-not-exist", page: 1 }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("hydrates live Perfume cards (promoted, unavailable, omitting archived), hides private media, and enforces 404 on unpublished sibling", async () => {
    const cat = await createAdminBlogCategory(adminDeps(), ctx(), { nameFa: "نقد", nameEn: "Reviews", slug: "reviews" });
    const brandId = await fx.brand("Peyda", "پیدا");
    const sizeId = await fx.size(50, true);
    const availablePerfume = await fx.perfume({ brandId, nameEn: "Amber Gold", prices: [[sizeId, 1_000_000]] });
    const unavailablePerfume = await fx.perfume({ brandId, nameEn: "Rare Oud", availability: "unavailable", prices: [[sizeId, 2_000_000]] });
    const archivedPerfume = await fx.perfume({ brandId, nameEn: "Old Mist", status: "archived", prices: [[sizeId, 500_000]] });

    const cover = await uploadBlog();
    const publicInline = await uploadBlog();
    const privateDraftOnly = await uploadBlog();

    const created = await createAdminBlogArticle(adminDeps(), ctx(), {
      slug: "amber-review",
      categoryId: cat.id,
      coverMediaObjectId: cover,
      titleFa: "بررسی عطر کهربا",
      shortDescriptionFa: "توضیح کوتاه فارسی بیش از بیست کاراکتر برای بررسی عطر کهربا.",
      seoTitleFa: null,
      metaDescriptionFa: null,
      coverAltFa: "کاور کهربا",
      bodyFa: docWith("متن بررسی فارسی", [
        { type: "articleImage", attrs: { mediaObjectId: publicInline, alt: "تصویر عمومی" } },
        { type: "perfumeCard", attrs: { perfumeId: availablePerfume.id } },
        { type: "perfumeCard", attrs: { perfumeId: unavailablePerfume.id } },
        { type: "perfumeCard", attrs: { perfumeId: archivedPerfume.id } },
      ]),
      titleEn: "Amber Review Draft",
      shortDescriptionEn: null,
      seoTitleEn: null,
      metaDescriptionEn: null,
      coverAltEn: null,
      bodyEn: docWith("Draft English", [{ type: "articleImage", attrs: { mediaObjectId: privateDraftOnly, alt: "private" } }]),
    });
    await publishAdminBlogArticle(adminDeps(), ctx(), created.id, { locale: "fa", updatedAt: created.updatedAt });

    // Published Persian detail
    const detailFa = await getPublicBlogArticle({ db: fx.db, mediaBaseUrl: MEDIA_BASE }, "amber-review", "fa");
    expect(detailFa.siblingPublished).toBe(false);
    expect(Object.keys(detailFa.media)).toEqual([publicInline]);
    expect(detailFa.media[privateDraftOnly]).toBeUndefined();
    expect(detailFa.perfumes[availablePerfume.id]).toMatchObject({ id: availablePerfume.id, unavailable: false, fromPriceToman: 1_000_000 });
    expect(detailFa.perfumes[unavailablePerfume.id]).toMatchObject({ id: unavailablePerfume.id, unavailable: true, fromPriceToman: 2_000_000 });
    expect(detailFa.perfumes[archivedPerfume.id]).toBeUndefined();

    // Unpublished English sibling -> 404
    await expect(getPublicBlogArticle({ db: fx.db, mediaBaseUrl: MEDIA_BASE }, "amber-review", "en")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("resolves 301 redirects for historical article & category slugs, evicts blog page cache on mutations, and builds single-locale vs bilingual sitemap entries", async () => {
    const cache = createBlogPageCache({
      render: async (url) => ({ status: 200, headers: { "content-type": "text/html" }, body: url }),
    });
    const unregister = registerBlogPageCacheEvictor(() => cache.clear());

    try {
      const cat = await createAdminBlogCategory(adminDeps(), ctx(), { nameFa: "راهنما", nameEn: "Guides", slug: "old-guides" });
      await updateAdminBlogCategory(adminDeps(), ctx(), cat.id, { nameFa: "راهنما", nameEn: "Guides", slug: "buying-guides" });

      // Category redirect preserves valid ?page=2 and drops ?page=1 / unknown params
      expect(await resolveBlogRedirect(fx.db, "/blog/category/old-guides", "?page=2&utm_source=x")).toBe("/blog/category/buying-guides?page=2");
      expect(await resolveBlogRedirect(fx.db, "/en/blog/category/old-guides", "?page=1")).toBe("/en/blog/category/buying-guides");

      const cover = await uploadBlog();
      const art = await createAdminBlogArticle(adminDeps(), ctx(), {
        slug: "old-winter-guide",
        categoryId: cat.id,
        coverMediaObjectId: cover,
        titleFa: "راهنمای زمستان",
        shortDescriptionFa: "توضیح کوتاه فارسی بیش از بیست کاراکتر برای راهنمای زمستان.",
        seoTitleFa: null,
        metaDescriptionFa: null,
        coverAltFa: "کاور",
        bodyFa: docWith("متن فارسی"),
        titleEn: "Winter Guide",
        shortDescriptionEn: "A twenty-plus character English summary for the winter guide.",
        seoTitleEn: null,
        metaDescriptionEn: null,
        coverAltEn: "Cover",
        bodyEn: docWith("English body"),
      });
      const pubFa = await publishAdminBlogArticle(adminDeps(), ctx(), art.id, { locale: "fa", updatedAt: art.updatedAt });
      const renamed = await updateAdminBlogArticle(adminDeps(), ctx(), art.id, {
        slug: "winter-guide",
        categoryId: cat.id,
        coverMediaObjectId: cover,
        titleFa: "راهنمای زمستان",
        shortDescriptionFa: "توضیح کوتاه فارسی بیش از بیست کاراکتر برای راهنمای زمستان.",
        seoTitleFa: null,
        metaDescriptionFa: null,
        coverAltFa: "کاور",
        bodyFa: docWith("متن فارسی"),
        titleEn: "Winter Guide",
        shortDescriptionEn: "A twenty-plus character English summary for the winter guide.",
        seoTitleEn: null,
        metaDescriptionEn: null,
        coverAltEn: "Cover",
        bodyEn: docWith("English body"),
        updatedAt: pubFa.updatedAt,
      });

      // Historical article slug redirects in published `fa`, returns null (404) in draft `en`
      expect(await resolveBlogRedirect(fx.db, "/blog/old-winter-guide", "")).toBe("/blog/winter-guide");
      expect(await resolveBlogRedirect(fx.db, "/en/blog/old-winter-guide", "")).toBeNull();

      // Single-locale sitemap: absolute loc + _sitemap: "fa-IR", NO alternatives, no /en/blog
      const sitemapFaOnly = await buildSitemapUrls(fx.db, "https://peyda.ir");
      expect(sitemapFaOnly.map((u) => u.loc)).toContain("/blog");
      expect(sitemapFaOnly.map((u) => u.loc)).not.toContain("/en/blog");
      expect(sitemapFaOnly).toContainEqual(
        expect.objectContaining({ loc: "https://peyda.ir/blog/winter-guide", _sitemap: "fa-IR", lastmod: renamed.contentUpdatedAtFa }),
      );
      expect(sitemapFaOnly.find((u) => u.loc.includes("winter-guide"))?.alternatives).toBeUndefined();
      expect(sitemapFaOnly.find((u) => u.loc.includes("old-winter-guide"))).toBeUndefined();

      // Publish English too -> bilingual sitemap emits explicit alternatives
      const pubBoth = await publishAdminBlogArticle(adminDeps(), ctx(), art.id, { locale: "en", updatedAt: renamed.updatedAt });
      expect(await resolveBlogRedirect(fx.db, "/en/blog/old-winter-guide", "")).toBe("/en/blog/winter-guide");

      const sitemapBoth = await buildSitemapUrls(fx.db, "https://peyda.ir");
      const faEntry = sitemapBoth.find((u) => u.loc === "/blog/winter-guide");
      const enEntry = sitemapBoth.find((u) => u.loc === "/en/blog/winter-guide");
      expect(faEntry?.alternatives).toEqual([
        { hreflang: "fa-IR", href: "https://peyda.ir/blog/winter-guide" },
        { hreflang: "en", href: "https://peyda.ir/en/blog/winter-guide" },
        { hreflang: "x-default", href: "https://peyda.ir/blog/winter-guide" },
      ]);
      expect(enEntry?.alternatives).toEqual(faEntry?.alternatives);

      // Cache eviction on unpublish and delete
      await cache.get("/blog/winter-guide", "/blog/winter-guide");
      expect(cache.size()).toBe(1);
      await unpublishAdminBlogArticle(adminDeps(), ctx(), art.id, { locale: "fa", updatedAt: pubBoth.updatedAt });
      expect(cache.size()).toBe(0);

      await cache.get("/en/blog/winter-guide", "/en/blog/winter-guide");
      expect(cache.size()).toBe(1);
      await deleteAdminBlogArticle(adminDeps(), ctx(), art.id);
      expect(cache.size()).toBe(0);
    } finally {
      unregister();
    }
  });
});
