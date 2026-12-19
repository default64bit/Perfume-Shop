// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { dbSuite, useCatalogFixtures } from "../support/catalog-fixtures";

// Real-PostgreSQL contract tests for the Blog schema (migration 0028_blog-schema.sql;
// docs/architecture/data-model.md "Blog effort schema changes").
dbSuite("blog schema constraints, FKs, and indexes", () => {
  const fx = useCatalogFixtures();

  const violation = async (promise: Promise<unknown>): Promise<string> => {
    try {
      await promise;
    } catch (error) {
      const e = error as { constraint?: string; message: string; cause?: { constraint?: string; message?: string } };
      return e.constraint ?? e.cause?.constraint ?? e.message;
    }
    return "NO_ERROR";
  };

  const indexDefinition = async (name: string) =>
    (await fx.q("SELECT indexdef FROM pg_indexes WHERE indexname = $1", [name]))[0]?.indexdef as string | undefined;

  async function createCategory(nameEn: string, slug: string, nameFa = "راهنمای خرید") {
    const id = randomUUID();
    const { blogCategories, blogCategorySlugs } = await import("../../../server/database/schema");
    await fx.db.transaction(async (tx) => {
      await tx.insert(blogCategories).values({ id, nameFa, nameEn, slug, searchText: `${nameEn.toLowerCase()} ${nameFa}` });
      await tx.insert(blogCategorySlugs).values({ categoryId: id, slug, isCurrent: true });
    });
    return id;
  }

  async function createDraftArticle(title: { fa?: string; en?: string } = { en: "Winter Perfume Guide" }) {
    const [row] = await fx.q(
      "INSERT INTO blog_articles (title_fa, title_en) VALUES ($1, $2) RETURNING id",
      [title.fa ?? null, title.en ?? null],
    );
    return row!.id as string;
  }

  async function setArticleSlug(articleId: string, slug: string) {
    await fx.q("UPDATE article_slugs SET is_current = false WHERE article_id = $1 AND is_current", [articleId]);
    await fx.q("INSERT INTO article_slugs (article_id, slug, is_current) VALUES ($1, $2, true)", [articleId, slug]);
    await fx.q("UPDATE blog_articles SET slug = $2 WHERE id = $1", [articleId, slug]);
  }

  describe("enums", () => {
    it("accepts 'blog' in media_purpose and 'draft' | 'published' in blog_locale_status", async () => {
      const [media] = await fx.q(
        "INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height, purpose) VALUES ('private', 'staging/blog.webp', 'image/webp', 500, 100, 100, 'blog') RETURNING purpose",
      );
      expect(media!.purpose).toBe("blog");
      expect(await violation(fx.q("INSERT INTO blog_articles (title_en, status_en) VALUES ('X', 'archived')"))).toMatch(/blog_locale_status/);
    });
  });

  describe("blog_categories and blog_category_slugs", () => {
    it("creates a category with its initial slug row in one transaction and rejects unowned slugs at commit", async () => {
      const id = await createCategory("Buying Guides", "buying-guides");
      const [cat] = await fx.q("SELECT slug FROM blog_categories WHERE id = $1", [id]);
      expect(cat!.slug).toBe("buying-guides");

      const { blogCategories } = await import("../../../server/database/schema");
      expect(
        await violation(
          fx.db.transaction(async (tx) => {
            await tx.insert(blogCategories).values({ nameFa: "تست", nameEn: "Unowned", slug: "unowned-slug" });
          }),
        ),
      ).toBe("blog_categories_slug_owned_fk");
    });

    it("enforces non-blank names (<= 80 chars), valid ASCII slugs (<= 80 chars), and unique name_en / slug", async () => {
      await createCategory("Scent Notes", "scent-notes");
      expect(await violation(createCategory("  scent notes  ", "scent-notes-2"))).toBe("blog_categories_name_en_unique");
      expect(await violation(createCategory("Other", "scent-notes"))).toBe("blog_categories_slug_unique");
      expect(await violation(createCategory("   ", "blank-en"))).toBe("blog_categories_name_en_valid");
      expect(await violation(createCategory("a".repeat(81), "long-en"))).toBe("blog_categories_name_en_valid");
      expect(await violation(createCategory("Valid En", "blank-fa", "   "))).toBe("blog_categories_name_fa_valid");
      expect(await violation(createCategory("Valid En", "long-fa", "ب".repeat(81)))).toBe("blog_categories_name_fa_valid");
      expect(await violation(createCategory("Bad Slug", "Bad_Slug"))).toBe("blog_categories_slug_valid");
      expect(await violation(createCategory("Too Long Slug", "a".repeat(81)))).toBe("blog_categories_slug_valid");
    });

    it("supports slug rename with 301 history, self-reclaim, one-current uniqueness, and blocks direct deletion of current slug", async () => {
      const catId = await createCategory("Seasonal", "seasonal-old");
      const otherCatId = await createCategory("Education", "education");

      // Cannot have two current slugs for the same category.
      expect(await violation(fx.q("INSERT INTO blog_category_slugs (category_id, slug, is_current) VALUES ($1, 'seasonal-second', true)", [catId]))).toBe(
        "blog_category_slugs_one_current_unique",
      );
      // Cannot claim another category's slug.
      expect(await violation(fx.q("INSERT INTO blog_category_slugs (category_id, slug, is_current) VALUES ($1, 'seasonal-old', false)", [otherCatId]))).toBe(
        "blog_category_slugs_slug_unique",
      );
      // Cannot directly delete the current slug while blog_categories references it.
      expect(await violation(fx.q("DELETE FROM blog_category_slugs WHERE slug = 'seasonal-old'"))).toBe("blog_categories_slug_owned_fk");

      // Rename preserves old slug as non-current for 301 redirect.
      await fx.q("UPDATE blog_category_slugs SET is_current = false WHERE category_id = $1 AND is_current", [catId]);
      await fx.q("INSERT INTO blog_category_slugs (category_id, slug, is_current) VALUES ($1, 'seasonal-new', true)", [catId]);
      await fx.q("UPDATE blog_categories SET slug = 'seasonal-new' WHERE id = $1", [catId]);

      // Self-reclaim flips old slug back to current.
      await fx.q("UPDATE blog_category_slugs SET is_current = false WHERE category_id = $1 AND is_current", [catId]);
      await fx.q("UPDATE blog_category_slugs SET is_current = true WHERE category_id = $1 AND slug = 'seasonal-old'", [catId]);
      await fx.q("UPDATE blog_categories SET slug = 'seasonal-old' WHERE id = $1", [catId]);

      const slugs = await fx.q("SELECT slug, is_current FROM blog_category_slugs WHERE category_id = $1 ORDER BY slug", [catId]);
      expect(slugs).toEqual([
        { slug: "seasonal-new", is_current: false },
        { slug: "seasonal-old", is_current: true },
      ]);
    });

    it("blocks deleting a category referenced by any article (even a draft) and cascades slug rows when unreferenced", async () => {
      const catId = await createCategory("Guides", "guides");
      const articleId = await createDraftArticle({ en: "Draft" });
      await fx.q("UPDATE blog_articles SET category_id = $1 WHERE id = $2", [catId, articleId]);

      expect(await violation(fx.q("DELETE FROM blog_categories WHERE id = $1", [catId]))).toBe(
        "blog_articles_category_id_blog_categories_id_fk",
      );

      // Once unreferenced, deleting the category succeeds and frees its slugs for reuse.
      await fx.q("DELETE FROM blog_articles WHERE id = $1", [articleId]);
      await fx.q("DELETE FROM blog_categories WHERE id = $1", [catId]);
      expect(await fx.q("SELECT 1 FROM blog_category_slugs WHERE slug = 'guides'")).toEqual([]);
      const reused = await createCategory("Guides Reborn", "guides");
      expect(reused).toBeTruthy();
    });
  });

  describe("blog_articles, article_slugs, blog_article_media, and blog_article_perfumes", () => {
    it("requires at least one non-blank title and allows multiple draft articles with NULL slug", async () => {
      expect(await violation(fx.q("INSERT INTO blog_articles (title_fa, title_en) VALUES (NULL, NULL)"))).toBe("blog_articles_at_least_one_title");
      expect(await violation(fx.q("INSERT INTO blog_articles (title_fa, title_en) VALUES ('   ', '')"))).toBe("blog_articles_at_least_one_title");

      const a = await createDraftArticle({ fa: "مقاله اول" });
      const b = await createDraftArticle({ en: "Second Draft" });
      expect(a).not.toBe(b);
    });

    it("enforces slug format, global uniqueness, ownership FK, one-current partial index, and 301 history", async () => {
      const a1 = await createDraftArticle({ en: "One" });
      const a2 = await createDraftArticle({ en: "Two" });

      expect(await violation(fx.q("INSERT INTO article_slugs (article_id, slug) VALUES ($1, 'Bad_Slug')", [a1]))).toBe("article_slugs_url_safe");
      expect(await violation(fx.q("INSERT INTO article_slugs (article_id, slug) VALUES ($1, $2)", [a1, "a".repeat(121)]))).toBe("article_slugs_url_safe");

      // Cannot set blog_articles.slug to a slug it does not own.
      expect(await violation(fx.q("UPDATE blog_articles SET slug = 'unowned' WHERE id = $1", [a1]))).toBe("blog_articles_slug_owned_fk");

      await setArticleSlug(a1, "winter-guide");
      // Cannot add a second current slug for the same article.
      expect(await violation(fx.q("INSERT INTO article_slugs (article_id, slug, is_current) VALUES ($1, 'winter-guide-2', true)", [a1]))).toBe(
        "article_slugs_one_current_unique",
      );
      // Another article cannot take a current or historical slug.
      expect(await violation(fx.q("INSERT INTO article_slugs (article_id, slug, is_current) VALUES ($1, 'winter-guide', true)", [a2]))).toBe(
        "article_slugs_slug_unique",
      );
      await setArticleSlug(a1, "winter-guide-v2");
      expect(await violation(fx.q("INSERT INTO article_slugs (article_id, slug, is_current) VALUES ($1, 'winter-guide', true)", [a2]))).toBe(
        "article_slugs_slug_unique",
      );
      // Hard-deleting article frees both current and historical slugs.
      await fx.q("DELETE FROM blog_articles WHERE id = $1", [a1]);
      expect(await fx.q("SELECT 1 FROM article_slugs WHERE article_id = $1", [a1])).toEqual([]);
      await setArticleSlug(a2, "winter-guide");
    });

    it("enforces per-locale publish completeness independently for fa and en", async () => {
      const catId = await createCategory("Guides", "perfume-guides");
      const coverId = await fx.media("images/cover.webp");
      const articleId = await createDraftArticle({ fa: "راهنمای عطر زمستانی" });
      await setArticleSlug(articleId, "winter-perfumes");

      // Missing category / cover / short_description / cover_alt / body / published_at / content_updated_at / ever_published fails CHECK.
      expect(
        await violation(fx.q("UPDATE blog_articles SET status_fa = 'published' WHERE id = $1", [articleId])),
      ).toBe("blog_articles_fa_published_complete");

      // Complete Persian fields while leaving English completely empty & draft succeeds!
      const doc = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "متن مقاله" }] }] });
      await fx.q(
        `UPDATE blog_articles
         SET category_id = $2, cover_media_object_id = $3, ever_published = true,
             status_fa = 'published', short_description_fa = 'توضیح کوتاه مقاله', cover_alt_fa = 'تصویر کاور',
             body_fa = $4::jsonb, published_at_fa = now(), content_updated_at_fa = now()
         WHERE id = $1`,
        [articleId, catId, coverId, doc],
      );

      // Publishing English without English fields still fails blog_articles_en_published_complete.
      expect(
        await violation(fx.q("UPDATE blog_articles SET status_en = 'published' WHERE id = $1", [articleId])),
      ).toBe("blog_articles_en_published_complete");

      // Completing English fields allows publishing English too.
      const docEn = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Article body" }] }] });
      await fx.q(
        `UPDATE blog_articles
         SET status_en = 'published', title_en = 'Winter Perfume Guide', short_description_en = 'Short English summary.',
             cover_alt_en = 'Cover image', body_en = $2::jsonb, published_at_en = now(), content_updated_at_en = now()
         WHERE id = $1`,
        [articleId, docEn],
      );

      // Cover media cannot be deleted while referenced.
      expect(await violation(fx.q("DELETE FROM media_objects WHERE id = $1", [coverId]))).toBe(
        "blog_articles_cover_media_object_id_media_objects_id_fk",
      );
    });

    it("enforces blog_article_media and blog_article_perfumes keys, locales, RESTRICT FKs, and CASCADE on article delete", async () => {
      const articleId = await createDraftArticle({ en: "Inline Refs" });
      const inlineMediaId = await fx.media("images/inline.webp");
      const [perfume] = await fx.q("INSERT INTO perfumes DEFAULT VALUES RETURNING id");

      // Invalid locale rejected on both join tables.
      expect(await violation(fx.q("INSERT INTO blog_article_media (article_id, locale, media_object_id) VALUES ($1, 'de', $2)", [articleId, inlineMediaId]))).toBe(
        "blog_article_media_locale_valid",
      );
      expect(await violation(fx.q("INSERT INTO blog_article_perfumes (article_id, locale, perfume_id) VALUES ($1, 'fr', $2)", [articleId, perfume!.id]))).toBe(
        "blog_article_perfumes_locale_valid",
      );

      // Same media/perfume can appear in both fa and en, but not twice in the same locale.
      await fx.q("INSERT INTO blog_article_media (article_id, locale, media_object_id) VALUES ($1, 'fa', $2), ($1, 'en', $2)", [articleId, inlineMediaId]);
      expect(await violation(fx.q("INSERT INTO blog_article_media (article_id, locale, media_object_id) VALUES ($1, 'fa', $2)", [articleId, inlineMediaId]))).toBe(
        "blog_article_media_article_id_locale_media_object_id_pk",
      );
      await fx.q("INSERT INTO blog_article_perfumes (article_id, locale, perfume_id) VALUES ($1, 'fa', $2), ($1, 'en', $2)", [articleId, perfume!.id]);
      expect(await violation(fx.q("INSERT INTO blog_article_perfumes (article_id, locale, perfume_id) VALUES ($1, 'en', $2)", [articleId, perfume!.id]))).toBe(
        "blog_article_perfumes_article_id_locale_perfume_id_pk",
      );

      // Referenced media and perfume cannot be deleted.
      expect(await violation(fx.q("DELETE FROM media_objects WHERE id = $1", [inlineMediaId]))).toBe(
        "blog_article_media_media_object_id_media_objects_id_fk",
      );
      expect(await violation(fx.q("DELETE FROM perfumes WHERE id = $1", [perfume!.id]))).toBe(
        "blog_article_perfumes_perfume_id_perfumes_id_fk",
      );

      // Deleting the article cascades both join tables.
      await fx.q("DELETE FROM blog_articles WHERE id = $1", [articleId]);
      expect(await fx.q("SELECT 1 FROM blog_article_media WHERE article_id = $1", [articleId])).toEqual([]);
      expect(await fx.q("SELECT 1 FROM blog_article_perfumes WHERE article_id = $1", [articleId])).toEqual([]);
    });
  });

  describe("listing and search indexes", () => {
    it("creates every required GIN trigram, partial listing, admin ordering, and join lookup index", async () => {
      expect(await indexDefinition("blog_categories_search_trgm_idx")).toContain("USING gin (search_text gin_trgm_ops)");
      expect(await indexDefinition("blog_articles_search_trgm_idx")).toContain("USING gin (search_text gin_trgm_ops)");
      expect(await indexDefinition("blog_articles_updated_idx")).toMatch(/updated_at DESC( NULLS LAST)?, id DESC( NULLS LAST)?/);
      expect(await indexDefinition("blog_articles_fa_listing_idx")).toMatch(/published_at_fa DESC( NULLS LAST)?, id DESC( NULLS LAST)?.*WHERE \(status_fa = 'published'::blog_locale_status\)/);
      expect(await indexDefinition("blog_articles_en_listing_idx")).toMatch(/published_at_en DESC( NULLS LAST)?, id DESC( NULLS LAST)?.*WHERE \(status_en = 'published'::blog_locale_status\)/);
      expect(await indexDefinition("blog_articles_fa_category_listing_idx")).toMatch(/category_id, published_at_fa DESC( NULLS LAST)?, id DESC( NULLS LAST)?.*WHERE \(status_fa = 'published'::blog_locale_status\)/);
      expect(await indexDefinition("blog_articles_en_category_listing_idx")).toMatch(/category_id, published_at_en DESC( NULLS LAST)?, id DESC( NULLS LAST)?.*WHERE \(status_en = 'published'::blog_locale_status\)/);
      expect(await indexDefinition("blog_article_media_media_idx")).toContain("(media_object_id)");
      expect(await indexDefinition("blog_article_perfumes_perfume_idx")).toContain("(perfume_id)");
    });
  });
});
