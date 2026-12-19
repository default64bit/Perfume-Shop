import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { BlogLocaleStatus, Locale } from "../../shared/constants/database-enums";
import type { BlogBodyDoc } from "../../shared/schemas/blog-body";
import {
  articleSlugs,
  blogArticles,
  blogCategories,
  blogCategorySlugs,
  mediaObjects,
} from "../database/schema";
import type { Executor } from "../database/types";

export interface PublicBlogCategoryRow {
  id: string;
  slug: string;
  nameFa: string;
  nameEn: string;
}

export interface PublicBlogArticleSummaryRow {
  id: string;
  slug: string;
  title: string;
  shortDescription: string;
  publishedAt: Date;
  contentUpdatedAt: Date;
  categoryId: string;
  categorySlug: string;
  categoryNameFa: string;
  categoryNameEn: string;
  coverObjectKey: string;
  coverWidth: number;
  coverHeight: number;
  coverAlt: string;
}

export interface PublicBlogArticleDetailRow extends PublicBlogArticleSummaryRow {
  seoTitle: string | null;
  metaDescription: string | null;
  siblingPublished: boolean;
  body: BlogBodyDoc;
}

export interface PublicBlogMediaRow {
  id: string;
  objectKey: string;
  width: number;
  height: number;
}

export interface BlogSitemapData {
  hasFa: boolean;
  hasEn: boolean;
  categories: { slug: string; hasFa: boolean; hasEn: boolean }[];
  articles: {
    slug: string;
    statusFa: BlogLocaleStatus;
    statusEn: BlogLocaleStatus;
    contentUpdatedAtFa: Date | null;
    contentUpdatedAtEn: Date | null;
  }[];
}

export async function hasPublishedBlogArticlesByLocale(db: Executor): Promise<{ fa: boolean; en: boolean }> {
  const [row] = await db
    .select({
      fa: sql<boolean>`EXISTS (SELECT 1 FROM blog_articles WHERE status_fa = 'published')`,
      en: sql<boolean>`EXISTS (SELECT 1 FROM blog_articles WHERE status_en = 'published')`,
    })
    .from(sql`(SELECT 1) AS _one`);
  return { fa: Boolean(row?.fa), en: Boolean(row?.en) };
}

export async function findPublicBlogCategoryBySlug(db: Executor, slug: string): Promise<PublicBlogCategoryRow | undefined> {
  const [row] = await db
    .select({
      id: blogCategories.id,
      slug: blogCategories.slug,
      nameFa: blogCategories.nameFa,
      nameEn: blogCategories.nameEn,
    })
    .from(blogCategories)
    .where(eq(blogCategories.slug, slug));
  return row;
}

export async function listActivePublicBlogCategories(db: Executor, locale: Locale): Promise<PublicBlogCategoryRow[]> {
  const statusCond = locale === "fa" ? eq(blogArticles.statusFa, "published") : eq(blogArticles.statusEn, "published");
  return db
    .selectDistinct({
      id: blogCategories.id,
      slug: blogCategories.slug,
      nameFa: blogCategories.nameFa,
      nameEn: blogCategories.nameEn,
    })
    .from(blogCategories)
    .innerJoin(blogArticles, and(eq(blogArticles.categoryId, blogCategories.id), statusCond))
    .orderBy(asc(blogCategories.nameEn), asc(blogCategories.id));
}

export async function listPublicBlogArticles(
  db: Executor,
  query: { locale: Locale; categoryId?: string; offset: number; limit: number },
): Promise<{ rows: PublicBlogArticleSummaryRow[]; total: number }> {
  const isFa = query.locale === "fa";
  const statusCond = isFa ? eq(blogArticles.statusFa, "published") : eq(blogArticles.statusEn, "published");
  const where = query.categoryId ? and(statusCond, eq(blogArticles.categoryId, query.categoryId)) : statusCond;
  const orderCol = isFa ? blogArticles.publishedAtFa : blogArticles.publishedAtEn;

  const [[countRow], rawRows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(blogArticles)
      .innerJoin(blogCategories, eq(blogCategories.id, blogArticles.categoryId))
      .innerJoin(mediaObjects, and(eq(mediaObjects.id, blogArticles.coverMediaObjectId), eq(mediaObjects.bucket, "public")))
      .where(where),
    db
      .select({
        id: blogArticles.id,
        slug: blogArticles.slug,
        title: isFa ? blogArticles.titleFa : blogArticles.titleEn,
        shortDescription: isFa ? blogArticles.shortDescriptionFa : blogArticles.shortDescriptionEn,
        publishedAt: isFa ? blogArticles.publishedAtFa : blogArticles.publishedAtEn,
        contentUpdatedAt: isFa ? blogArticles.contentUpdatedAtFa : blogArticles.contentUpdatedAtEn,
        coverAlt: isFa ? blogArticles.coverAltFa : blogArticles.coverAltEn,
        categoryId: blogCategories.id,
        categorySlug: blogCategories.slug,
        categoryNameFa: blogCategories.nameFa,
        categoryNameEn: blogCategories.nameEn,
        coverObjectKey: mediaObjects.objectKey,
        coverWidth: mediaObjects.width,
        coverHeight: mediaObjects.height,
      })
      .from(blogArticles)
      .innerJoin(blogCategories, eq(blogCategories.id, blogArticles.categoryId))
      // Defense-in-depth: never serve a private-bucket media object on a public blog read.
      .innerJoin(mediaObjects, and(eq(mediaObjects.id, blogArticles.coverMediaObjectId), eq(mediaObjects.bucket, "public")))
      .where(where)
      .orderBy(desc(orderCol), desc(blogArticles.id))
      .offset(query.offset)
      .limit(query.limit),
  ]);

  const rows: PublicBlogArticleSummaryRow[] = rawRows
    .filter((row) => row.slug && row.title && row.shortDescription && row.publishedAt && row.contentUpdatedAt && row.coverAlt)
    .map((row) => ({
      id: row.id,
      slug: row.slug!,
      title: row.title!,
      shortDescription: row.shortDescription!,
      publishedAt: row.publishedAt!,
      contentUpdatedAt: row.contentUpdatedAt!,
      categoryId: row.categoryId,
      categorySlug: row.categorySlug,
      categoryNameFa: row.categoryNameFa,
      categoryNameEn: row.categoryNameEn,
      coverObjectKey: row.coverObjectKey,
      coverWidth: row.coverWidth,
      coverHeight: row.coverHeight,
      coverAlt: row.coverAlt!,
    }));

  return { rows, total: countRow?.total ?? 0 };
}

export async function findPublicBlogArticleBySlug(
  db: Executor,
  slug: string,
  locale: Locale,
): Promise<PublicBlogArticleDetailRow | undefined> {
  const isFa = locale === "fa";
  const statusCond = isFa ? eq(blogArticles.statusFa, "published") : eq(blogArticles.statusEn, "published");

  const [row] = await db
    .select({
      id: blogArticles.id,
      slug: blogArticles.slug,
      title: isFa ? blogArticles.titleFa : blogArticles.titleEn,
      shortDescription: isFa ? blogArticles.shortDescriptionFa : blogArticles.shortDescriptionEn,
      seoTitle: isFa ? blogArticles.seoTitleFa : blogArticles.seoTitleEn,
      metaDescription: isFa ? blogArticles.metaDescriptionFa : blogArticles.metaDescriptionEn,
      publishedAt: isFa ? blogArticles.publishedAtFa : blogArticles.publishedAtEn,
      contentUpdatedAt: isFa ? blogArticles.contentUpdatedAtFa : blogArticles.contentUpdatedAtEn,
      coverAlt: isFa ? blogArticles.coverAltFa : blogArticles.coverAltEn,
      body: isFa ? blogArticles.bodyFa : blogArticles.bodyEn,
      siblingStatus: isFa ? blogArticles.statusEn : blogArticles.statusFa,
      categoryId: blogCategories.id,
      categorySlug: blogCategories.slug,
      categoryNameFa: blogCategories.nameFa,
      categoryNameEn: blogCategories.nameEn,
      coverObjectKey: mediaObjects.objectKey,
      coverWidth: mediaObjects.width,
      coverHeight: mediaObjects.height,
    })
    .from(blogArticles)
    .innerJoin(blogCategories, eq(blogCategories.id, blogArticles.categoryId))
    // Defense-in-depth: require cover media to be promoted to the public bucket.
    .innerJoin(mediaObjects, and(eq(mediaObjects.id, blogArticles.coverMediaObjectId), eq(mediaObjects.bucket, "public")))
    .where(and(eq(blogArticles.slug, slug), statusCond));

  if (!row || !row.slug || !row.title || !row.shortDescription || !row.publishedAt || !row.contentUpdatedAt || !row.coverAlt || !row.body) {
    return undefined;
  }

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    shortDescription: row.shortDescription,
    seoTitle: row.seoTitle,
    metaDescription: row.metaDescription,
    publishedAt: row.publishedAt,
    contentUpdatedAt: row.contentUpdatedAt,
    siblingPublished: row.siblingStatus === "published",
    body: row.body as BlogBodyDoc,
    categoryId: row.categoryId,
    categorySlug: row.categorySlug,
    categoryNameFa: row.categoryNameFa,
    categoryNameEn: row.categoryNameEn,
    coverObjectKey: row.coverObjectKey,
    coverWidth: row.coverWidth,
    coverHeight: row.coverHeight,
    coverAlt: row.coverAlt,
  };
}

export async function findPublicMediaByIds(db: Executor, ids: readonly string[]): Promise<PublicBlogMediaRow[]> {
  if (ids.length === 0) return [];
  return db
    .select({
      id: mediaObjects.id,
      objectKey: mediaObjects.objectKey,
      width: mediaObjects.width,
      height: mediaObjects.height,
    })
    .from(mediaObjects)
    .where(and(inArray(mediaObjects.id, [...ids]), eq(mediaObjects.bucket, "public")));
}

/** Current slug of an Article if `slug` is a historical slug AND the requested locale is currently published. */
export async function resolveHistoricalArticleSlug(db: Executor, slug: string, locale: Locale): Promise<string | null> {
  const statusCond = locale === "fa" ? eq(blogArticles.statusFa, "published") : eq(blogArticles.statusEn, "published");
  const [row] = await db
    .select({ currentSlug: blogArticles.slug })
    .from(articleSlugs)
    .innerJoin(blogArticles, and(eq(blogArticles.id, articleSlugs.articleId), statusCond))
    .where(and(eq(articleSlugs.slug, slug), eq(articleSlugs.isCurrent, false)));
  return row?.currentSlug ?? null;
}

/** Current slug of a Blog category if `slug` is a historical category slug. */
export async function resolveHistoricalCategorySlug(db: Executor, slug: string): Promise<string | null> {
  const [row] = await db
    .select({ currentSlug: blogCategories.slug })
    .from(blogCategorySlugs)
    .innerJoin(blogCategories, eq(blogCategories.id, blogCategorySlugs.categoryId))
    .where(and(eq(blogCategorySlugs.slug, slug), eq(blogCategorySlugs.isCurrent, false)));
  return row?.currentSlug ?? null;
}

export async function listPublishedBlogSitemapData(db: Executor): Promise<BlogSitemapData> {
  const [hasLocale, categoryRows, articleRows] = await Promise.all([
    hasPublishedBlogArticlesByLocale(db),
    db
      .select({
        slug: blogCategories.slug,
        hasFa: sql<boolean>`bool_or(${blogArticles.statusFa} = 'published')`,
        hasEn: sql<boolean>`bool_or(${blogArticles.statusEn} = 'published')`,
      })
      .from(blogCategories)
      .innerJoin(
        blogArticles,
        and(
          eq(blogArticles.categoryId, blogCategories.id),
          or(eq(blogArticles.statusFa, "published"), eq(blogArticles.statusEn, "published")),
        ),
      )
      .groupBy(blogCategories.id, blogCategories.slug)
      .orderBy(asc(blogCategories.slug)),
    db
      .select({
        slug: blogArticles.slug,
        statusFa: blogArticles.statusFa,
        statusEn: blogArticles.statusEn,
        contentUpdatedAtFa: blogArticles.contentUpdatedAtFa,
        contentUpdatedAtEn: blogArticles.contentUpdatedAtEn,
      })
      .from(blogArticles)
      .where(or(eq(blogArticles.statusFa, "published"), eq(blogArticles.statusEn, "published")))
      .orderBy(asc(blogArticles.slug)),
  ]);

  return {
    hasFa: hasLocale.fa,
    hasEn: hasLocale.en,
    categories: categoryRows.map((c) => ({ slug: c.slug, hasFa: Boolean(c.hasFa), hasEn: Boolean(c.hasEn) })),
    articles: articleRows
      .filter((a): a is typeof a & { slug: string } => typeof a.slug === "string" && a.slug.length > 0),
  };
}
