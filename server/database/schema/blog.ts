import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz, updatedAt, uuidPk } from "./_helpers";
import { mediaObjects, perfumes } from "./catalog";
import { blogLocaleStatusEnum } from "./enums";

// Flat bilingual editorial groupings for Blog Articles (.specs/blog/spec.md, .specs/admin-blog/spec.md).
// Deleting a category is allowed only while zero Articles reference it (enforced by ON DELETE RESTRICT
// on `blog_articles.category_id`). Its composite FK to `blog_category_slugs` is altered to
// DEFERRABLE INITIALLY DEFERRED in the migration so a category and its initial slug row can be
// inserted in one transaction while `blog_categories.slug` remains NOT NULL.
export const blogCategories = pgTable(
  "blog_categories",
  {
    id: uuidPk(),
    nameFa: text().notNull(),
    nameEn: text().notNull(),
    slug: text().notNull(),
    searchText: text().notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("blog_categories_name_fa_valid", sql`btrim(${t.nameFa}) <> '' AND char_length(${t.nameFa}) <= 80`),
    check("blog_categories_name_en_valid", sql`btrim(${t.nameEn}) <> '' AND char_length(${t.nameEn}) <= 80`),
    check("blog_categories_slug_valid", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(${t.slug}) <= 80`),
    index("blog_categories_search_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    uniqueIndex("blog_categories_name_en_unique").on(sql`lower(btrim(${t.nameEn}))`),
    uniqueIndex("blog_categories_slug_unique").on(t.slug),
    foreignKey({
      name: "blog_categories_slug_owned_fk",
      columns: [t.id, t.slug],
      foreignColumns: [blogCategorySlugs.categoryId, blogCategorySlugs.slug],
    }).onDelete("restrict"),
  ],
);

// Current and historical slugs for Blog categories. Non-current rows serve permanent 301 redirects;
// self-reclaim flips an old row back to `is_current = true` inside one transaction. Deleting an
// unreferenced category cascades its slug rows so those slugs become available again.
export const blogCategorySlugs = pgTable(
  "blog_category_slugs",
  {
    id: uuidPk(),
    categoryId: uuid()
      .notNull()
      .references((): AnyPgColumn => blogCategories.id, { onDelete: "cascade" }),
    slug: text().notNull(),
    isCurrent: boolean().notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("blog_category_slugs_slug_unique").on(t.slug),
    unique("blog_category_slugs_category_slug_unique").on(t.categoryId, t.slug),
    uniqueIndex("blog_category_slugs_one_current_unique")
      .on(t.categoryId)
      .where(sql`${t.isCurrent}`),
    check("blog_category_slugs_url_safe", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(${t.slug}) <= 80`),
  ],
);

// Paired Persian/English editorial Articles behind one shared ASCII slug, one Blog category, and one
// shared cover image. Each locale publishes and unpublishes independently (`draft` <-> `published`),
// and bodies are stored as strict Zod-validated ProseMirror JSON AST (`jsonb`, ADR-0035).
export const blogArticles = pgTable(
  "blog_articles",
  {
    id: uuidPk(),
    slug: text(),
    categoryId: uuid().references(() => blogCategories.id, { onDelete: "restrict" }),
    coverMediaObjectId: uuid().references(() => mediaObjects.id, { onDelete: "restrict" }),
    everPublished: boolean().notNull().default(false),
    // Persian (`fa`) locale fields
    statusFa: blogLocaleStatusEnum().notNull().default("draft"),
    titleFa: text(),
    shortDescriptionFa: text(),
    seoTitleFa: text(),
    metaDescriptionFa: text(),
    coverAltFa: text(),
    bodyFa: jsonb(),
    publishedAtFa: timestamptz(),
    contentUpdatedAtFa: timestamptz(),
    // English (`en`) locale fields
    statusEn: blogLocaleStatusEnum().notNull().default("draft"),
    titleEn: text(),
    shortDescriptionEn: text(),
    seoTitleEn: text(),
    metaDescriptionEn: text(),
    coverAltEn: text(),
    bodyEn: jsonb(),
    publishedAtEn: timestamptz(),
    contentUpdatedAtEn: timestamptz(),
    searchText: text().notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      "blog_articles_slug_valid",
      sql`${t.slug} IS NULL OR (${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(${t.slug}) <= 120)`,
    ),
    check(
      "blog_articles_at_least_one_title",
      sql`btrim(coalesce(${t.titleFa}, '')) <> '' OR btrim(coalesce(${t.titleEn}, '')) <> ''`,
    ),
    check(
      "blog_articles_fa_published_complete",
      sql`${t.statusFa} <> 'published' OR (
        ${t.slug} IS NOT NULL
        AND ${t.categoryId} IS NOT NULL
        AND ${t.coverMediaObjectId} IS NOT NULL
        AND btrim(coalesce(${t.titleFa}, '')) <> ''
        AND btrim(coalesce(${t.shortDescriptionFa}, '')) <> ''
        AND btrim(coalesce(${t.coverAltFa}, '')) <> ''
        AND ${t.bodyFa} IS NOT NULL
        AND ${t.publishedAtFa} IS NOT NULL
        AND ${t.contentUpdatedAtFa} IS NOT NULL
        AND ${t.everPublished}
      )`,
    ),
    check(
      "blog_articles_en_published_complete",
      sql`${t.statusEn} <> 'published' OR (
        ${t.slug} IS NOT NULL
        AND ${t.categoryId} IS NOT NULL
        AND ${t.coverMediaObjectId} IS NOT NULL
        AND btrim(coalesce(${t.titleEn}, '')) <> ''
        AND btrim(coalesce(${t.shortDescriptionEn}, '')) <> ''
        AND btrim(coalesce(${t.coverAltEn}, '')) <> ''
        AND ${t.bodyEn} IS NOT NULL
        AND ${t.publishedAtEn} IS NOT NULL
        AND ${t.contentUpdatedAtEn} IS NOT NULL
        AND ${t.everPublished}
      )`,
    ),
    uniqueIndex("blog_articles_slug_unique").on(t.slug).where(sql`${t.slug} IS NOT NULL`),
    foreignKey({
      name: "blog_articles_slug_owned_fk",
      columns: [t.id, t.slug],
      foreignColumns: [articleSlugs.articleId, articleSlugs.slug],
    }).onDelete("restrict"),
    index("blog_articles_search_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    index("blog_articles_category_idx").on(t.categoryId),
    index("blog_articles_cover_media_idx")
      .on(t.coverMediaObjectId)
      .where(sql`${t.coverMediaObjectId} IS NOT NULL`),
    index("blog_articles_fa_listing_idx")
      .on(t.publishedAtFa.desc(), t.id.desc())
      .where(sql`${t.statusFa} = 'published'`),
    index("blog_articles_en_listing_idx")
      .on(t.publishedAtEn.desc(), t.id.desc())
      .where(sql`${t.statusEn} = 'published'`),
    index("blog_articles_fa_category_listing_idx")
      .on(t.categoryId, t.publishedAtFa.desc(), t.id.desc())
      .where(sql`${t.statusFa} = 'published'`),
    index("blog_articles_en_category_listing_idx")
      .on(t.categoryId, t.publishedAtEn.desc(), t.id.desc())
      .where(sql`${t.statusEn} = 'published'`),
    index("blog_articles_updated_idx").on(t.updatedAt.desc(), t.id.desc()),
  ],
);

// Current and historical slugs for Blog Articles. Hard-deleting an Article clears/cascades its rows
// so freed slugs can be reused, while renaming an ever-published Article preserves historical 301s.
export const articleSlugs = pgTable(
  "article_slugs",
  {
    id: uuidPk(),
    articleId: uuid()
      .notNull()
      .references((): AnyPgColumn => blogArticles.id, { onDelete: "cascade" }),
    slug: text().notNull(),
    isCurrent: boolean().notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("article_slugs_slug_unique").on(t.slug),
    unique("article_slugs_article_slug_unique").on(t.articleId, t.slug),
    uniqueIndex("article_slugs_one_current_unique")
      .on(t.articleId)
      .where(sql`${t.isCurrent}`),
    check("article_slugs_url_safe", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(${t.slug}) <= 120`),
  ],
);

// Inline image references extracted from validated Article bodies per locale. Replaced transactionally
// on every Article save; protects inline images from `media-gc` and drives per-locale promotion.
export const blogArticleMedia = pgTable(
  "blog_article_media",
  {
    articleId: uuid()
      .notNull()
      .references(() => blogArticles.id, { onDelete: "cascade" }),
    locale: text().notNull(),
    mediaObjectId: uuid()
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.locale, t.mediaObjectId] }),
    check("blog_article_media_locale_valid", sql`${t.locale} IN ('fa', 'en')`),
    index("blog_article_media_media_idx").on(t.mediaObjectId),
  ],
);

// Inline Perfume card and Perfume link references extracted from validated Article bodies per locale.
export const blogArticlePerfumes = pgTable(
  "blog_article_perfumes",
  {
    articleId: uuid()
      .notNull()
      .references(() => blogArticles.id, { onDelete: "cascade" }),
    locale: text().notNull(),
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.locale, t.perfumeId] }),
    check("blog_article_perfumes_locale_valid", sql`${t.locale} IN ('fa', 'en')`),
    index("blog_article_perfumes_perfume_idx").on(t.perfumeId),
  ],
);
