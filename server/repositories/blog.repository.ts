import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import type { BlogLocaleStatus, Locale } from "../../shared/constants/database-enums";
import type { AdminBlogStatusFilter } from "../../shared/schemas/admin-blog";
import type { BlogBodyDoc } from "../../shared/schemas/blog-body";
import {
  articleSlugs,
  blogArticleMedia,
  blogArticlePerfumes,
  blogArticles,
  blogCategories,
  blogCategorySlugs,
  bottleSizes,
  brands,
  mediaObjects,
  perfumeImages,
  perfumeSizePrices,
  perfumes,
} from "../database/schema";
import type { Executor } from "../database/types";

export interface BlogCategoryRecord {
  id: string;
  nameFa: string;
  nameEn: string;
  slug: string;
  articleCount: number;
  updatedAt: Date;
}

export interface BlogArticleListRecord {
  id: string;
  slug: string | null;
  titleFa: string | null;
  titleEn: string | null;
  statusFa: BlogLocaleStatus;
  statusEn: BlogLocaleStatus;
  category: { id: string; nameFa: string; nameEn: string; slug: string } | null;
  coverMedia: { id: string; bucket: "private" | "public"; objectKey: string } | null;
  updatedAt: Date;
}

export interface BlogArticleRecord {
  id: string;
  slug: string | null;
  categoryId: string | null;
  coverMediaObjectId: string | null;
  everPublished: boolean;
  statusFa: BlogLocaleStatus;
  titleFa: string | null;
  shortDescriptionFa: string | null;
  seoTitleFa: string | null;
  metaDescriptionFa: string | null;
  coverAltFa: string | null;
  bodyFa: BlogBodyDoc | null;
  publishedAtFa: Date | null;
  contentUpdatedAtFa: Date | null;
  statusEn: BlogLocaleStatus;
  titleEn: string | null;
  shortDescriptionEn: string | null;
  seoTitleEn: string | null;
  metaDescriptionEn: string | null;
  coverAltEn: string | null;
  bodyEn: BlogBodyDoc | null;
  publishedAtEn: Date | null;
  contentUpdatedAtEn: Date | null;
  searchText: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface BlogMediaObjectRow {
  id: string;
  bucket: "private" | "public";
  objectKey: string;
  width: number;
  height: number;
  mimeType: string;
  byteSize: number;
}

export interface BlogPerfumeRow {
  id: string;
  slug: string | null;
  nameFa: string | null;
  nameEn: string | null;
  brandNameFa: string | null;
  brandNameEn: string | null;
  status: "draft" | "published" | "archived";
  availability: "available" | "unavailable";
  thumbnailBucket: "private" | "public" | null;
  thumbnailObjectKey: string | null;
  thumbnailMediaId: string | null;
  fromPriceToman: number | null;
}

// ---------------------------------------------------------------------------
// Blog categories
// ---------------------------------------------------------------------------

export async function countBlogCategories(db: Executor): Promise<number> {
  const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(blogCategories);
  return row?.total ?? 0;
}

export async function listBlogCategories(
  db: Executor,
  query: { pattern?: string; offset: number; limit: number },
): Promise<{ rows: BlogCategoryRecord[]; total: number }> {
  const where = query.pattern ? ilike(blogCategories.searchText, query.pattern) : undefined;
  const [[countRow], rows] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(blogCategories).where(where),
    db
      .select({
        id: blogCategories.id,
        nameFa: blogCategories.nameFa,
        nameEn: blogCategories.nameEn,
        slug: blogCategories.slug,
        updatedAt: blogCategories.updatedAt,
        articleCount: sql<number>`(SELECT count(*)::int FROM blog_articles WHERE blog_articles.category_id = blog_categories.id)`,
      })
      .from(blogCategories)
      .where(where)
      .orderBy(desc(blogCategories.updatedAt), desc(blogCategories.id))
      .offset(query.offset)
      .limit(query.limit),
  ]);
  return { rows, total: countRow?.total ?? 0 };
}

export async function findBlogCategoryById(db: Executor, id: string): Promise<BlogCategoryRecord | undefined> {
  const [row] = await db
    .select({
      id: blogCategories.id,
      nameFa: blogCategories.nameFa,
      nameEn: blogCategories.nameEn,
      slug: blogCategories.slug,
      updatedAt: blogCategories.updatedAt,
      articleCount: sql<number>`(SELECT count(*)::int FROM blog_articles WHERE blog_articles.category_id = blog_categories.id)`,
    })
    .from(blogCategories)
    .where(eq(blogCategories.id, id));
  return row;
}

export async function findBlogCategorySlugOwner(
  db: Executor,
  slug: string,
): Promise<{ categoryId: string; isCurrent: boolean } | undefined> {
  const [row] = await db
    .select({ categoryId: blogCategorySlugs.categoryId, isCurrent: blogCategorySlugs.isCurrent })
    .from(blogCategorySlugs)
    .where(eq(blogCategorySlugs.slug, slug));
  return row;
}

export async function insertBlogCategory(
  tx: Executor,
  values: { nameFa: string; nameEn: string; slug: string; searchText: string },
): Promise<string> {
  const id = randomUUID();
  // `blog_categories_slug_owned_fk` is DEFERRABLE INITIALLY DEFERRED, so inserting both rows in
  // one transaction validates slug ownership at commit.
  await tx.insert(blogCategories).values({
    id,
    nameFa: values.nameFa,
    nameEn: values.nameEn,
    slug: values.slug,
    searchText: values.searchText,
  });
  await tx.insert(blogCategorySlugs).values({ categoryId: id, slug: values.slug, isCurrent: true });
  return id;
}

export async function updateBlogCategory(
  tx: Executor,
  id: string,
  values: { nameFa: string; nameEn: string; slug: string; searchText: string; slugChanged: boolean },
): Promise<void> {
  if (values.slugChanged) {
    await tx
      .update(blogCategorySlugs)
      .set({ isCurrent: false })
      .where(and(eq(blogCategorySlugs.categoryId, id), eq(blogCategorySlugs.isCurrent, true)));
    const [existingOwn] = await tx
      .select({ id: blogCategorySlugs.id })
      .from(blogCategorySlugs)
      .where(and(eq(blogCategorySlugs.categoryId, id), eq(blogCategorySlugs.slug, values.slug)));
    if (existingOwn) {
      await tx.update(blogCategorySlugs).set({ isCurrent: true }).where(eq(blogCategorySlugs.id, existingOwn.id));
    } else {
      await tx.insert(blogCategorySlugs).values({ categoryId: id, slug: values.slug, isCurrent: true });
    }
  }
  await tx
    .update(blogCategories)
    .set({
      nameFa: values.nameFa,
      nameEn: values.nameEn,
      slug: values.slug,
      searchText: values.searchText,
      updatedAt: new Date(),
    })
    .where(eq(blogCategories.id, id));
}

export async function deleteBlogCategory(tx: Executor, id: string): Promise<void> {
  await tx.delete(blogCategories).where(eq(blogCategories.id, id));
}

// ---------------------------------------------------------------------------
// Blog articles
// ---------------------------------------------------------------------------

function articleStatusFilterCondition(status: AdminBlogStatusFilter): SQL | undefined {
  switch (status) {
    case "all":
      return undefined;
    case "published":
      return or(eq(blogArticles.statusFa, "published"), eq(blogArticles.statusEn, "published"));
    case "draft":
      return and(eq(blogArticles.statusFa, "draft"), eq(blogArticles.statusEn, "draft"));
    case "fa_published":
      return eq(blogArticles.statusFa, "published");
    case "en_published":
      return eq(blogArticles.statusEn, "published");
    case "missing_translation":
      return or(
        and(eq(blogArticles.statusFa, "published"), eq(blogArticles.statusEn, "draft")),
        and(eq(blogArticles.statusEn, "published"), eq(blogArticles.statusFa, "draft")),
      );
  }
}

export async function listBlogArticles(
  db: Executor,
  query: { pattern?: string; categoryId?: string; status: AdminBlogStatusFilter; offset: number; limit: number },
): Promise<{ rows: BlogArticleListRecord[]; total: number }> {
  const conditions: SQL[] = [];
  if (query.pattern) conditions.push(ilike(blogArticles.searchText, query.pattern));
  if (query.categoryId) conditions.push(eq(blogArticles.categoryId, query.categoryId));
  const statusCond = articleStatusFilterCondition(query.status);
  if (statusCond) conditions.push(statusCond);
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [[countRow], rawRows] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(blogArticles).where(where),
    db
      .select({
        id: blogArticles.id,
        slug: blogArticles.slug,
        titleFa: blogArticles.titleFa,
        titleEn: blogArticles.titleEn,
        statusFa: blogArticles.statusFa,
        statusEn: blogArticles.statusEn,
        updatedAt: blogArticles.updatedAt,
        categoryId: blogCategories.id,
        categoryNameFa: blogCategories.nameFa,
        categoryNameEn: blogCategories.nameEn,
        categorySlug: blogCategories.slug,
        coverMediaId: mediaObjects.id,
        coverMediaBucket: mediaObjects.bucket,
        coverMediaKey: mediaObjects.objectKey,
      })
      .from(blogArticles)
      .leftJoin(blogCategories, eq(blogCategories.id, blogArticles.categoryId))
      .leftJoin(mediaObjects, eq(mediaObjects.id, blogArticles.coverMediaObjectId))
      .where(where)
      .orderBy(desc(blogArticles.updatedAt), desc(blogArticles.id))
      .offset(query.offset)
      .limit(query.limit),
  ]);

  const rows: BlogArticleListRecord[] = rawRows.map((row) => ({
    id: row.id,
    slug: row.slug,
    titleFa: row.titleFa,
    titleEn: row.titleEn,
    statusFa: row.statusFa,
    statusEn: row.statusEn,
    updatedAt: row.updatedAt,
    category:
      row.categoryId && row.categoryNameFa && row.categoryNameEn && row.categorySlug
        ? { id: row.categoryId, nameFa: row.categoryNameFa, nameEn: row.categoryNameEn, slug: row.categorySlug }
        : null,
    coverMedia:
      row.coverMediaId && row.coverMediaBucket && row.coverMediaKey
        ? { id: row.coverMediaId, bucket: row.coverMediaBucket, objectKey: row.coverMediaKey }
        : null,
  }));
  return { rows, total: countRow?.total ?? 0 };
}

export async function findBlogArticleById(db: Executor, id: string): Promise<BlogArticleRecord | undefined> {
  const [row] = await db.select().from(blogArticles).where(eq(blogArticles.id, id));
  return row as BlogArticleRecord | undefined;
}

export async function findArticleSlugs(db: Executor, articleId: string): Promise<{ slug: string; isCurrent: boolean }[]> {
  return db
    .select({ slug: articleSlugs.slug, isCurrent: articleSlugs.isCurrent })
    .from(articleSlugs)
    .where(eq(articleSlugs.articleId, articleId))
    .orderBy(asc(articleSlugs.createdAt), asc(articleSlugs.slug));
}

export async function findArticleSlugOwner(
  db: Executor,
  slug: string,
): Promise<{ articleId: string; isCurrent: boolean } | undefined> {
  const [row] = await db
    .select({ articleId: articleSlugs.articleId, isCurrent: articleSlugs.isCurrent })
    .from(articleSlugs)
    .where(eq(articleSlugs.slug, slug));
  return row;
}

export async function insertBlogArticle(
  tx: Executor,
  values: {
    slug: string | null;
    categoryId: string | null;
    coverMediaObjectId: string | null;
    titleFa: string | null;
    shortDescriptionFa: string | null;
    seoTitleFa: string | null;
    metaDescriptionFa: string | null;
    coverAltFa: string | null;
    bodyFa: BlogBodyDoc | null;
    titleEn: string | null;
    shortDescriptionEn: string | null;
    seoTitleEn: string | null;
    metaDescriptionEn: string | null;
    coverAltEn: string | null;
    bodyEn: BlogBodyDoc | null;
    searchText: string;
  },
): Promise<string> {
  const [inserted] = await tx
    .insert(blogArticles)
    .values({
      slug: null,
      categoryId: values.categoryId,
      coverMediaObjectId: values.coverMediaObjectId,
      titleFa: values.titleFa,
      shortDescriptionFa: values.shortDescriptionFa,
      seoTitleFa: values.seoTitleFa,
      metaDescriptionFa: values.metaDescriptionFa,
      coverAltFa: values.coverAltFa,
      bodyFa: values.bodyFa,
      titleEn: values.titleEn,
      shortDescriptionEn: values.shortDescriptionEn,
      seoTitleEn: values.seoTitleEn,
      metaDescriptionEn: values.metaDescriptionEn,
      coverAltEn: values.coverAltEn,
      bodyEn: values.bodyEn,
      searchText: values.searchText,
    })
    .returning({ id: blogArticles.id });
  const id = inserted!.id;
  if (values.slug) {
    await tx.insert(articleSlugs).values({ articleId: id, slug: values.slug, isCurrent: true });
    await tx.update(blogArticles).set({ slug: values.slug }).where(eq(blogArticles.id, id));
  }
  return id;
}

export async function replaceArticleSlug(
  tx: Executor,
  articleId: string,
  nextSlug: string | null,
  preserveHistory: boolean,
): Promise<void> {
  if (nextSlug === null) {
    await tx.update(blogArticles).set({ slug: null }).where(eq(blogArticles.id, articleId));
    await tx.delete(articleSlugs).where(eq(articleSlugs.articleId, articleId));
    return;
  }

  if (!preserveHistory) {
    // Draft never published: overwrite slug cleanly without keeping 301 history rows.
    await tx.update(blogArticles).set({ slug: null }).where(eq(blogArticles.id, articleId));
    await tx.delete(articleSlugs).where(eq(articleSlugs.articleId, articleId));
    await tx.insert(articleSlugs).values({ articleId, slug: nextSlug, isCurrent: true });
    await tx.update(blogArticles).set({ slug: nextSlug }).where(eq(blogArticles.id, articleId));
    return;
  }

  // Ever published: preserve previous slugs as non-current 301 redirects; self-reclaim flips old row back.
  await tx
    .update(articleSlugs)
    .set({ isCurrent: false })
    .where(and(eq(articleSlugs.articleId, articleId), eq(articleSlugs.isCurrent, true)));
  const [existingOwn] = await tx
    .select({ id: articleSlugs.id })
    .from(articleSlugs)
    .where(and(eq(articleSlugs.articleId, articleId), eq(articleSlugs.slug, nextSlug)));
  if (existingOwn) {
    await tx.update(articleSlugs).set({ isCurrent: true }).where(eq(articleSlugs.id, existingOwn.id));
  } else {
    await tx.insert(articleSlugs).values({ articleId, slug: nextSlug, isCurrent: true });
  }
  await tx.update(blogArticles).set({ slug: nextSlug }).where(eq(blogArticles.id, articleId));
}

export async function updateBlogArticleFields(
  tx: Executor,
  id: string,
  values: Partial<typeof blogArticles.$inferInsert>,
): Promise<void> {
  await tx.update(blogArticles).set(values).where(eq(blogArticles.id, id));
}

export async function replaceArticleMediaRefs(
  tx: Executor,
  articleId: string,
  refs: readonly { locale: Locale; mediaObjectId: string }[],
): Promise<void> {
  await tx.delete(blogArticleMedia).where(eq(blogArticleMedia.articleId, articleId));
  if (refs.length > 0) {
    await tx.insert(blogArticleMedia).values(refs.map((ref) => ({ articleId, locale: ref.locale, mediaObjectId: ref.mediaObjectId })));
  }
}

export async function replaceArticlePerfumeRefs(
  tx: Executor,
  articleId: string,
  refs: readonly { locale: Locale; perfumeId: string }[],
): Promise<void> {
  await tx.delete(blogArticlePerfumes).where(eq(blogArticlePerfumes.articleId, articleId));
  if (refs.length > 0) {
    await tx.insert(blogArticlePerfumes).values(refs.map((ref) => ({ articleId, locale: ref.locale, perfumeId: ref.perfumeId })));
  }
}

export async function deleteBlogArticle(tx: Executor, id: string): Promise<void> {
  await tx.delete(blogArticles).where(eq(blogArticles.id, id));
}

// ---------------------------------------------------------------------------
// Media & Perfume lookups for Blog editor & picker
// ---------------------------------------------------------------------------

export async function findMediaRecordsByIds(db: Executor, ids: readonly string[]): Promise<BlogMediaObjectRow[]> {
  if (ids.length === 0) return [];
  return db
    .select({
      id: mediaObjects.id,
      bucket: mediaObjects.bucket,
      objectKey: mediaObjects.objectKey,
      width: mediaObjects.width,
      height: mediaObjects.height,
      mimeType: mediaObjects.mimeType,
      byteSize: mediaObjects.byteSize,
    })
    .from(mediaObjects)
    .where(inArray(mediaObjects.id, [...ids]));
}

export async function findExistingPerfumeIds(db: Executor, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.select({ id: perfumes.id }).from(perfumes).where(inArray(perfumes.id, [...ids]));
  return new Set(rows.map((row) => row.id));
}

async function hydrateBlogPerfumeRows(db: Executor, baseRows: {
  id: string;
  slug: string | null;
  nameFa: string | null;
  nameEn: string | null;
  brandNameFa: string | null;
  brandNameEn: string | null;
  status: "draft" | "published" | "archived";
  availability: "available" | "unavailable";
}[]): Promise<BlogPerfumeRow[]> {
  if (baseRows.length === 0) return [];
  const ids = baseRows.map((row) => row.id);

  const [primaryImages, minPrices] = await Promise.all([
    db
      .select({
        perfumeId: perfumeImages.perfumeId,
        mediaId: mediaObjects.id,
        bucket: mediaObjects.bucket,
        objectKey: mediaObjects.objectKey,
      })
      .from(perfumeImages)
      .innerJoin(mediaObjects, eq(mediaObjects.id, perfumeImages.mediaObjectId))
      .where(and(inArray(perfumeImages.perfumeId, ids), eq(perfumeImages.isPrimary, true))),
    db
      .select({
        perfumeId: perfumeSizePrices.perfumeId,
        minPrice: sql<number>`min(${perfumeSizePrices.priceToman})::bigint`,
      })
      .from(perfumeSizePrices)
      .innerJoin(bottleSizes, and(eq(bottleSizes.id, perfumeSizePrices.bottleSizeId), eq(bottleSizes.enabled, true)))
      .where(inArray(perfumeSizePrices.perfumeId, ids))
      .groupBy(perfumeSizePrices.perfumeId),
  ]);

  const imageMap = new Map(primaryImages.map((img) => [img.perfumeId, img]));
  const priceMap = new Map(minPrices.map((p) => [p.perfumeId, Number(p.minPrice)]));

  return baseRows.map((row) => {
    const img = imageMap.get(row.id);
    const price = priceMap.get(row.id);
    return {
      ...row,
      thumbnailBucket: img?.bucket ?? null,
      thumbnailObjectKey: img?.objectKey ?? null,
      thumbnailMediaId: img?.mediaId ?? null,
      fromPriceToman: price !== undefined && Number.isFinite(price) ? price : null,
    };
  });
}

export async function findBlogPerfumesByIds(db: Executor, ids: readonly string[]): Promise<BlogPerfumeRow[]> {
  if (ids.length === 0) return [];
  const baseRows = await db
    .select({
      id: perfumes.id,
      slug: perfumes.slug,
      nameFa: perfumes.nameFa,
      nameEn: perfumes.nameEn,
      brandNameFa: brands.nameFa,
      brandNameEn: brands.nameEn,
      status: perfumes.status,
      availability: perfumes.availability,
    })
    .from(perfumes)
    .leftJoin(brands, eq(brands.id, perfumes.brandId))
    .where(inArray(perfumes.id, [...ids]));
  return hydrateBlogPerfumeRows(db, baseRows);
}

export async function searchBlogPerfumes(
  db: Executor,
  query: { pattern?: string; limit: number },
): Promise<BlogPerfumeRow[]> {
  const conditions: SQL[] = [eq(perfumes.status, "published")];
  if (query.pattern) conditions.push(ilike(perfumes.searchText, query.pattern));
  const baseRows = await db
    .select({
      id: perfumes.id,
      slug: perfumes.slug,
      nameFa: perfumes.nameFa,
      nameEn: perfumes.nameEn,
      brandNameFa: brands.nameFa,
      brandNameEn: brands.nameEn,
      status: perfumes.status,
      availability: perfumes.availability,
    })
    .from(perfumes)
    .leftJoin(brands, eq(brands.id, perfumes.brandId))
    .where(and(...conditions))
    .orderBy(desc(perfumes.updatedAt), desc(perfumes.id))
    .limit(query.limit);
  return hydrateBlogPerfumeRows(db, baseRows);
}
