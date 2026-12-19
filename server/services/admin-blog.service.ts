import type { Locale } from "../../shared/constants/database-enums";
import {
  type AdminBlogArticleCreateInput,
  type AdminBlogArticleDetail,
  type AdminBlogArticleListRow,
  type AdminBlogArticleLocaleActionInput,
  type AdminBlogArticlesList,
  type AdminBlogArticlesQuery,
  type AdminBlogArticleUpdateInput,
  type AdminBlogCategoriesList,
  type AdminBlogCategoriesQuery,
  type AdminBlogCategoryInput,
  type AdminBlogCategoryRow,
  type AdminBlogMediaItem,
  type AdminBlogPerfumePickerItem,
  type AdminBlogPerfumePickerQuery,
  missingBlogPublishFields,
} from "../../shared/schemas/admin-blog";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import { extractBlogBodyMediaIds, extractBlogBodyPerfumeRefs, type BlogBodyDoc } from "../../shared/schemas/blog-body";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import type { Db, Executor } from "../database/types";
import * as blogRepo from "../repositories/blog.repository";
import * as mediaRepo from "../repositories/media.repository";
import { containsPattern } from "../repositories/search.repository";
import { evictBlogPageCache } from "../utils/blog-page-cache-eviction";
import {
  blogCategoryInUse,
  DomainError,
  duplicateName,
  duplicateSlug,
  incompleteArticle,
  staleContent,
  validationFailed,
} from "../utils/domain-errors";
import { publicMediaUrl } from "../utils/media-url";
import type { ObjectStorage } from "../utils/object-storage";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import {
  discardStagingCopy,
  previewUrlOf,
  promoteStagedMedia,
  resolveStagedMedia,
  type Promotion,
  type ResolvedMedia,
} from "./admin-media.service";

export interface AdminBlogDeps {
  db: Db;
  storage?: ObjectStorage;
  mediaBaseUrl?: string;
  now?: () => Date;
  evictCache?: () => void;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");

function pgError(error: unknown): { code?: string; constraint?: string } {
  const candidate = error as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } } | null;
  return {
    code: candidate?.code ?? candidate?.cause?.code,
    constraint: candidate?.constraint ?? candidate?.cause?.constraint,
  };
}

function mediaUrlOf(media: { id: string; bucket: "private" | "public"; objectKey: string }, mediaBaseUrl = ""): string {
  return media.bucket === "public" ? publicMediaUrl(mediaBaseUrl, media.objectKey) : previewUrlOf(media.id);
}

function categorySearchText(input: { nameFa: string; nameEn: string; slug: string }): string {
  return normalizeSearchText(`${input.nameFa} ${input.nameEn} ${input.slug}`);
}

function articleSearchText(input: { titleFa: string | null; titleEn: string | null; slug: string | null }): string {
  return normalizeSearchText(`${input.titleFa ?? ""} ${input.titleEn ?? ""} ${input.slug ?? ""}`);
}

function toCategoryRow(row: blogRepo.BlogCategoryRecord): AdminBlogCategoryRow {
  return {
    id: row.id,
    nameFa: row.nameFa,
    nameEn: row.nameEn,
    slug: row.slug,
    articleCount: row.articleCount,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPerfumePickerItem(row: blogRepo.BlogPerfumeRow, mediaBaseUrl = ""): AdminBlogPerfumePickerItem {
  const thumbnailUrl =
    row.thumbnailMediaId && row.thumbnailBucket && row.thumbnailObjectKey
      ? mediaUrlOf({ id: row.thumbnailMediaId, bucket: row.thumbnailBucket, objectKey: row.thumbnailObjectKey }, mediaBaseUrl)
      : null;
  return {
    id: row.id,
    slug: row.slug,
    nameFa: row.nameFa,
    nameEn: row.nameEn,
    brandName: row.brandNameEn ? { fa: row.brandNameFa, en: row.brandNameEn } : null,
    status: row.status,
    availability: row.availability,
    thumbnailUrl,
    fromPriceToman: row.fromPriceToman,
  };
}

async function buildArticleDetail(db: Executor, id: string, mediaBaseUrl = ""): Promise<AdminBlogArticleDetail> {
  const row = await blogRepo.findBlogArticleById(db, id);
  if (!row) throw notFound();

  const mediaIds = new Set<string>();
  if (row.coverMediaObjectId) mediaIds.add(row.coverMediaObjectId);
  for (const mediaId of extractBlogBodyMediaIds(row.bodyFa)) mediaIds.add(mediaId);
  for (const mediaId of extractBlogBodyMediaIds(row.bodyEn)) mediaIds.add(mediaId);

  const perfumeIds = new Set<string>([
    ...extractBlogBodyPerfumeRefs(row.bodyFa).allPerfumeIds,
    ...extractBlogBodyPerfumeRefs(row.bodyEn).allPerfumeIds,
  ]);

  const [slugRows, mediaRows, perfumeRows] = await Promise.all([
    blogRepo.findArticleSlugs(db, id),
    blogRepo.findMediaRecordsByIds(db, [...mediaIds]),
    blogRepo.findBlogPerfumesByIds(db, [...perfumeIds]),
  ]);

  const media: Record<string, AdminBlogMediaItem> = {};
  for (const item of mediaRows) {
    media[item.id] = {
      id: item.id,
      bucket: item.bucket,
      url: mediaUrlOf(item, mediaBaseUrl),
      width: item.width,
      height: item.height,
      mimeType: item.mimeType,
      byteSize: item.byteSize,
    };
  }

  const perfumesMap: Record<string, AdminBlogPerfumePickerItem> = {};
  for (const perfume of perfumeRows) {
    perfumesMap[perfume.id] = toPerfumePickerItem(perfume, mediaBaseUrl);
  }

  return {
    id: row.id,
    slug: row.slug,
    categoryId: row.categoryId,
    coverMediaObjectId: row.coverMediaObjectId,
    everPublished: row.everPublished,
    statusFa: row.statusFa,
    titleFa: row.titleFa,
    shortDescriptionFa: row.shortDescriptionFa,
    seoTitleFa: row.seoTitleFa,
    metaDescriptionFa: row.metaDescriptionFa,
    coverAltFa: row.coverAltFa,
    bodyFa: row.bodyFa,
    publishedAtFa: row.publishedAtFa ? row.publishedAtFa.toISOString() : null,
    contentUpdatedAtFa: row.contentUpdatedAtFa ? row.contentUpdatedAtFa.toISOString() : null,
    statusEn: row.statusEn,
    titleEn: row.titleEn,
    shortDescriptionEn: row.shortDescriptionEn,
    seoTitleEn: row.seoTitleEn,
    metaDescriptionEn: row.metaDescriptionEn,
    coverAltEn: row.coverAltEn,
    bodyEn: row.bodyEn,
    publishedAtEn: row.publishedAtEn ? row.publishedAtEn.toISOString() : null,
    contentUpdatedAtEn: row.contentUpdatedAtEn ? row.contentUpdatedAtEn.toISOString() : null,
    historicalSlugs: slugRows.filter((s) => !s.isCurrent).map((s) => s.slug),
    media,
    perfumes: perfumesMap,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function collectMediaRefs(bodyFa: BlogBodyDoc | null, bodyEn: BlogBodyDoc | null): { locale: Locale; mediaObjectId: string }[] {
  return [
    ...extractBlogBodyMediaIds(bodyFa).map((mediaObjectId) => ({ locale: "fa" as const, mediaObjectId })),
    ...extractBlogBodyMediaIds(bodyEn).map((mediaObjectId) => ({ locale: "en" as const, mediaObjectId })),
  ];
}

function collectPerfumeRefs(bodyFa: BlogBodyDoc | null, bodyEn: BlogBodyDoc | null): { locale: Locale; perfumeId: string }[] {
  return [
    ...extractBlogBodyPerfumeRefs(bodyFa).allPerfumeIds.map((perfumeId) => ({ locale: "fa" as const, perfumeId })),
    ...extractBlogBodyPerfumeRefs(bodyEn).allPerfumeIds.map((perfumeId) => ({ locale: "en" as const, perfumeId })),
  ];
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export async function listAdminBlogCategories(
  { db }: AdminBlogDeps,
  query: AdminBlogCategoriesQuery,
): Promise<AdminBlogCategoriesList> {
  const normalized = query.q ? normalizeSearchText(query.q) : "";
  const { rows, total } = await blogRepo.listBlogCategories(db, {
    pattern: normalized ? containsPattern(normalized) : undefined,
    offset: pageOffset(query.page),
    limit: ADMIN_PAGE_SIZE,
  });
  return {
    items: rows.map(toCategoryRow),
    total,
    page: query.page,
    pageSize: ADMIN_PAGE_SIZE,
  };
}

export async function createAdminBlogCategory(
  deps: AdminBlogDeps,
  context: AuditContext,
  input: AdminBlogCategoryInput,
): Promise<AdminBlogCategoryRow> {
  try {
    const id = await auditedTransaction(deps.db, context, async (tx) => {
      const slugOwner = await blogRepo.findBlogCategorySlugOwner(tx, input.slug);
      if (slugOwner) throw duplicateSlug();
      const createdId = await blogRepo.insertBlogCategory(tx, {
        nameFa: input.nameFa,
        nameEn: input.nameEn,
        slug: input.slug,
        searchText: categorySearchText(input),
      });
      return {
        result: createdId,
        audit: {
          action: "blog_category.create",
          entityType: "blog_category",
          entityId: createdId,
          changeSummary: { nameEn: input.nameEn, slug: input.slug },
        },
      };
    });
    (deps.evictCache ?? evictBlogPageCache)();
    return toCategoryRow((await blogRepo.findBlogCategoryById(deps.db, id))!);
  } catch (error) {
    const pg = pgError(error);
    if (pg.code === "23505") {
      if (pg.constraint?.includes("slug")) throw duplicateSlug();
      throw duplicateName("nameEn");
    }
    throw error;
  }
}

export async function updateAdminBlogCategory(
  deps: AdminBlogDeps,
  context: AuditContext,
  id: string,
  input: AdminBlogCategoryInput,
): Promise<AdminBlogCategoryRow> {
  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const before = await blogRepo.findBlogCategoryById(tx, id);
      if (!before) throw notFound();

      const slugChanged = before.slug !== input.slug;
      if (slugChanged) {
        const owner = await blogRepo.findBlogCategorySlugOwner(tx, input.slug);
        if (owner && owner.categoryId !== id) throw duplicateSlug();
      }

      await blogRepo.updateBlogCategory(tx, id, {
        nameFa: input.nameFa,
        nameEn: input.nameEn,
        slug: input.slug,
        searchText: categorySearchText(input),
        slugChanged,
      });

      const changedFields: string[] = [];
      if (before.nameFa !== input.nameFa) changedFields.push("nameFa");
      if (before.nameEn !== input.nameEn) changedFields.push("nameEn");
      if (slugChanged) changedFields.push("slug");

      return {
        result: undefined,
        audit: {
          action: "blog_category.update",
          entityType: "blog_category",
          entityId: id,
          changeSummary: {
            slug: input.slug,
            ...(slugChanged ? { previousSlug: before.slug } : {}),
            changedFields,
          },
        },
      };
    });
    (deps.evictCache ?? evictBlogPageCache)();
    return toCategoryRow((await blogRepo.findBlogCategoryById(deps.db, id))!);
  } catch (error) {
    const pg = pgError(error);
    if (pg.code === "23505") {
      if (pg.constraint?.includes("slug")) throw duplicateSlug();
      throw duplicateName("nameEn");
    }
    throw error;
  }
}

export async function deleteAdminBlogCategory(deps: AdminBlogDeps, context: AuditContext, id: string): Promise<void> {
  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const before = await blogRepo.findBlogCategoryById(tx, id);
      if (!before) throw notFound();
      if (before.articleCount > 0) throw blogCategoryInUse(before.articleCount);
      await blogRepo.deleteBlogCategory(tx, id);
      return {
        result: undefined,
        audit: {
          action: "blog_category.delete",
          entityType: "blog_category",
          entityId: id,
          changeSummary: { nameEn: before.nameEn, slug: before.slug },
        },
      };
    });
    (deps.evictCache ?? evictBlogPageCache)();
  } catch (error) {
    const pg = pgError(error);
    if (pg.code === "23503" || pg.code === "23001") {
      const current = await blogRepo.findBlogCategoryById(deps.db, id);
      throw blogCategoryInUse(current?.articleCount ?? 1);
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Articles
// ---------------------------------------------------------------------------

export async function listAdminBlogArticles(
  { db, mediaBaseUrl }: AdminBlogDeps,
  query: AdminBlogArticlesQuery,
): Promise<AdminBlogArticlesList> {
  const normalized = query.q ? normalizeSearchText(query.q) : "";
  const [{ rows, total }, categoryCount] = await Promise.all([
    blogRepo.listBlogArticles(db, {
      pattern: normalized ? containsPattern(normalized) : undefined,
      categoryId: query.category,
      status: query.status,
      offset: pageOffset(query.page),
      limit: ADMIN_PAGE_SIZE,
    }),
    blogRepo.countBlogCategories(db),
  ]);

  const items: AdminBlogArticleListRow[] = rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    titleFa: row.titleFa,
    titleEn: row.titleEn,
    statusFa: row.statusFa,
    statusEn: row.statusEn,
    category: row.category,
    coverUrl: row.coverMedia ? mediaUrlOf(row.coverMedia, mediaBaseUrl) : null,
    updatedAt: row.updatedAt.toISOString(),
  }));

  return {
    items,
    total,
    page: query.page,
    pageSize: ADMIN_PAGE_SIZE,
    hasCategories: categoryCount > 0,
  };
}

export async function getAdminBlogArticle({ db, mediaBaseUrl }: AdminBlogDeps, id: string): Promise<AdminBlogArticleDetail> {
  return buildArticleDetail(db, id, mediaBaseUrl);
}

export async function createAdminBlogArticle(
  deps: AdminBlogDeps,
  context: AuditContext,
  input: AdminBlogArticleCreateInput,
): Promise<AdminBlogArticleDetail> {
  const mediaRefs = collectMediaRefs(input.bodyFa, input.bodyEn);
  const perfumeRefs = collectPerfumeRefs(input.bodyFa, input.bodyEn);

  try {
    const id = await auditedTransaction(deps.db, context, async (tx) => {
      if (input.categoryId) {
        const category = await blogRepo.findBlogCategoryById(tx, input.categoryId);
        if (!category) throw validationFailed({ categoryId: ["not_found"] });
      }
      if (input.slug) {
        const owner = await blogRepo.findArticleSlugOwner(tx, input.slug);
        if (owner) throw duplicateSlug();
      }

      // Verify all referenced media objects are staged blog uploads owned by this admin.
      const distinctMediaIds = new Set<string>([
        ...(input.coverMediaObjectId ? [input.coverMediaObjectId] : []),
        ...mediaRefs.map((ref) => ref.mediaObjectId),
      ]);
      for (const mediaObjectId of distinctMediaIds) {
        await resolveStagedMedia(tx, { mediaObjectId, purpose: "blog", actorUserId: context.actorUserId });
      }

      // Verify all referenced perfumes exist.
      const distinctPerfumeIds = [...new Set(perfumeRefs.map((ref) => ref.perfumeId))];
      if (distinctPerfumeIds.length > 0) {
        const existing = await blogRepo.findExistingPerfumeIds(tx, distinctPerfumeIds);
        if (existing.size !== distinctPerfumeIds.length) throw validationFailed({ perfumes: ["not_found"] });
      }

      const createdId = await blogRepo.insertBlogArticle(tx, {
        slug: input.slug,
        categoryId: input.categoryId,
        coverMediaObjectId: input.coverMediaObjectId,
        titleFa: input.titleFa,
        shortDescriptionFa: input.shortDescriptionFa,
        seoTitleFa: input.seoTitleFa,
        metaDescriptionFa: input.metaDescriptionFa,
        coverAltFa: input.coverAltFa,
        bodyFa: input.bodyFa,
        titleEn: input.titleEn,
        shortDescriptionEn: input.shortDescriptionEn,
        seoTitleEn: input.seoTitleEn,
        metaDescriptionEn: input.metaDescriptionEn,
        coverAltEn: input.coverAltEn,
        bodyEn: input.bodyEn,
        searchText: articleSearchText({ titleFa: input.titleFa, titleEn: input.titleEn, slug: input.slug }),
      });

      await blogRepo.replaceArticleMediaRefs(tx, createdId, mediaRefs);
      await blogRepo.replaceArticlePerfumeRefs(tx, createdId, perfumeRefs);

      const changedFields: string[] = [];
      if (input.slug) changedFields.push("slug");
      if (input.categoryId) changedFields.push("categoryId");
      if (input.coverMediaObjectId) changedFields.push("coverMediaObjectId");
      if (input.titleFa) changedFields.push("titleFa");
      if (input.bodyFa) changedFields.push("bodyFa");
      if (input.titleEn) changedFields.push("titleEn");
      if (input.bodyEn) changedFields.push("bodyEn");

      return {
        result: createdId,
        audit: {
          action: "blog_article.create",
          entityType: "blog_article",
          entityId: createdId,
          changeSummary: {
            ...(input.slug ? { slug: input.slug } : {}),
            ...(input.categoryId ? { categoryId: input.categoryId } : {}),
            changedFields,
          },
        },
      };
    });

    (deps.evictCache ?? evictBlogPageCache)();
    return buildArticleDetail(deps.db, id, deps.mediaBaseUrl);
  } catch (error) {
    const pg = pgError(error);
    if (pg.code === "23505" && pg.constraint?.includes("slug")) throw duplicateSlug();
    throw error;
  }
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export async function updateAdminBlogArticle(
  deps: AdminBlogDeps,
  context: AuditContext,
  id: string,
  input: AdminBlogArticleUpdateInput,
): Promise<AdminBlogArticleDetail> {
  const now = (deps.now ?? (() => new Date()))();
  const mediaRefs = collectMediaRefs(input.bodyFa, input.bodyEn);
  const perfumeRefs = collectPerfumeRefs(input.bodyFa, input.bodyEn);
  const promotions: Promotion[] = [];

  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const before = await blogRepo.findBlogArticleById(tx, id);
      if (!before) throw notFound();

      if (before.updatedAt.toISOString() !== input.updatedAt) {
        const current = await buildArticleDetail(tx, id, deps.mediaBaseUrl);
        throw staleContent(current as unknown as Record<string, unknown>);
      }

      if (before.everPublished && input.slug === null) {
        throw validationFailed({ slug: ["required"] });
      }

      // Saving an already-published locale cannot make it incomplete.
      if (before.statusFa === "published") {
        const missingFa = missingBlogPublishFields(input, "fa");
        if (missingFa.length > 0) throw incompleteArticle(missingFa);
      }
      if (before.statusEn === "published") {
        const missingEn = missingBlogPublishFields(input, "en");
        if (missingEn.length > 0) throw incompleteArticle(missingEn);
      }

      if (input.categoryId && input.categoryId !== before.categoryId) {
        const category = await blogRepo.findBlogCategoryById(tx, input.categoryId);
        if (!category) throw validationFailed({ categoryId: ["not_found"] });
      }

      const slugChanged = before.slug !== input.slug;
      if (slugChanged && input.slug !== null) {
        const owner = await blogRepo.findArticleSlugOwner(tx, input.slug);
        if (owner && owner.articleId !== id) throw duplicateSlug();
      }

      // Resolve all referenced media objects for this article.
      const distinctMediaIds = new Set<string>([
        ...(input.coverMediaObjectId ? [input.coverMediaObjectId] : []),
        ...mediaRefs.map((ref) => ref.mediaObjectId),
      ]);
      const resolvedMedia = new Map<string, ResolvedMedia>();
      for (const mediaObjectId of distinctMediaIds) {
        resolvedMedia.set(
          mediaObjectId,
          await resolveStagedMedia(tx, {
            mediaObjectId,
            purpose: "blog",
            actorUserId: context.actorUserId,
            owner: { kind: "blog-article", id },
          }),
        );
      }

      // Verify all referenced perfumes exist.
      const distinctPerfumeIds = [...new Set(perfumeRefs.map((ref) => ref.perfumeId))];
      if (distinctPerfumeIds.length > 0) {
        const existing = await blogRepo.findExistingPerfumeIds(tx, distinctPerfumeIds);
        if (existing.size !== distinctPerfumeIds.length) throw validationFailed({ perfumes: ["not_found"] });
      }

      // Promote any private media referenced by a currently-published locale (checking `bucket === "private"`,
      // NEVER `!attached`, so media shared from a draft sibling locale always promotes).
      const publicRequiredIds = new Set<string>();
      if (before.statusFa === "published") {
        if (input.coverMediaObjectId) publicRequiredIds.add(input.coverMediaObjectId);
        for (const mediaId of extractBlogBodyMediaIds(input.bodyFa)) publicRequiredIds.add(mediaId);
      }
      if (before.statusEn === "published") {
        if (input.coverMediaObjectId) publicRequiredIds.add(input.coverMediaObjectId);
        for (const mediaId of extractBlogBodyMediaIds(input.bodyEn)) publicRequiredIds.add(mediaId);
      }
      for (const mediaId of publicRequiredIds) {
        const media = resolvedMedia.get(mediaId);
        if (media && media.bucket === "private") {
          if (!deps.storage) throw new Error("ObjectStorage is required to promote blog media");
          promotions.push(await promoteStagedMedia(tx, deps.storage, media));
        }
      }

      // Compute changed fields (metadata-only for audit & contentUpdatedAt bump rules).
      const changedFields: string[] = [];
      let sharedChanged = false;
      let faChanged = false;
      let enChanged = false;

      if (slugChanged) {
        changedFields.push("slug");
        sharedChanged = true;
      }
      if (before.categoryId !== input.categoryId) {
        changedFields.push("categoryId");
        sharedChanged = true;
      }
      if (before.coverMediaObjectId !== input.coverMediaObjectId) {
        changedFields.push("coverMediaObjectId");
        sharedChanged = true;
      }

      const faPairs: [string, unknown, unknown][] = [
        ["titleFa", before.titleFa, input.titleFa],
        ["shortDescriptionFa", before.shortDescriptionFa, input.shortDescriptionFa],
        ["seoTitleFa", before.seoTitleFa, input.seoTitleFa],
        ["metaDescriptionFa", before.metaDescriptionFa, input.metaDescriptionFa],
        ["coverAltFa", before.coverAltFa, input.coverAltFa],
      ];
      for (const [field, prev, next] of faPairs) {
        if (prev !== next) {
          changedFields.push(field);
          faChanged = true;
        }
      }
      if (!sameJson(before.bodyFa, input.bodyFa)) {
        changedFields.push("bodyFa");
        faChanged = true;
      }

      const enPairs: [string, unknown, unknown][] = [
        ["titleEn", before.titleEn, input.titleEn],
        ["shortDescriptionEn", before.shortDescriptionEn, input.shortDescriptionEn],
        ["seoTitleEn", before.seoTitleEn, input.seoTitleEn],
        ["metaDescriptionEn", before.metaDescriptionEn, input.metaDescriptionEn],
        ["coverAltEn", before.coverAltEn, input.coverAltEn],
      ];
      for (const [field, prev, next] of enPairs) {
        if (prev !== next) {
          changedFields.push(field);
          enChanged = true;
        }
      }
      if (!sameJson(before.bodyEn, input.bodyEn)) {
        changedFields.push("bodyEn");
        enChanged = true;
      }

      if (slugChanged) {
        await blogRepo.replaceArticleSlug(tx, id, input.slug, before.everPublished);
      }

      await blogRepo.updateBlogArticleFields(tx, id, {
        categoryId: input.categoryId,
        coverMediaObjectId: input.coverMediaObjectId,
        titleFa: input.titleFa,
        shortDescriptionFa: input.shortDescriptionFa,
        seoTitleFa: input.seoTitleFa,
        metaDescriptionFa: input.metaDescriptionFa,
        coverAltFa: input.coverAltFa,
        bodyFa: input.bodyFa,
        ...(before.statusFa === "published" && (sharedChanged || faChanged) ? { contentUpdatedAtFa: now } : {}),
        titleEn: input.titleEn,
        shortDescriptionEn: input.shortDescriptionEn,
        seoTitleEn: input.seoTitleEn,
        metaDescriptionEn: input.metaDescriptionEn,
        coverAltEn: input.coverAltEn,
        bodyEn: input.bodyEn,
        ...(before.statusEn === "published" && (sharedChanged || enChanged) ? { contentUpdatedAtEn: now } : {}),
        searchText: articleSearchText({ titleFa: input.titleFa, titleEn: input.titleEn, slug: input.slug }),
        updatedAt: now,
      });

      await blogRepo.replaceArticleMediaRefs(tx, id, mediaRefs);
      await blogRepo.replaceArticlePerfumeRefs(tx, id, perfumeRefs);

      return {
        result: undefined,
        audit: {
          action: "blog_article.update",
          entityType: "blog_article",
          entityId: id,
          changeSummary: {
            ...(input.slug ? { slug: input.slug } : {}),
            ...(slugChanged && before.slug ? { previousSlug: before.slug } : {}),
            changedFields,
          },
        },
      };
    });

    if (deps.storage) {
      for (const promotion of promotions) await discardStagingCopy(deps.storage, promotion);
    }
    (deps.evictCache ?? evictBlogPageCache)();
    return buildArticleDetail(deps.db, id, deps.mediaBaseUrl);
  } catch (error) {
    const pg = pgError(error);
    if (pg.code === "23505" && pg.constraint?.includes("slug")) throw duplicateSlug();
    throw error;
  }
}

export async function publishAdminBlogArticle(
  deps: AdminBlogDeps,
  context: AuditContext,
  id: string,
  input: AdminBlogArticleLocaleActionInput,
): Promise<AdminBlogArticleDetail> {
  const now = (deps.now ?? (() => new Date()))();
  const promotions: Promotion[] = [];

  await auditedTransaction(deps.db, context, async (tx) => {
    const before = await blogRepo.findBlogArticleById(tx, id);
    if (!before) throw notFound();

    if (before.updatedAt.toISOString() !== input.updatedAt) {
      const current = await buildArticleDetail(tx, id, deps.mediaBaseUrl);
      throw staleContent(current as unknown as Record<string, unknown>);
    }

    const missing = missingBlogPublishFields(before, input.locale);
    if (missing.length > 0) throw incompleteArticle(missing);

    // Promote cover + this locale's inline images whose `bucket === "private"` (never `!attached`).
    const localeBody = input.locale === "fa" ? before.bodyFa : before.bodyEn;
    const toPromoteIds = new Set<string>([
      ...(before.coverMediaObjectId ? [before.coverMediaObjectId] : []),
      ...extractBlogBodyMediaIds(localeBody),
    ]);
    for (const mediaId of toPromoteIds) {
      const media = await mediaRepo.findMedia(tx, mediaId);
      if (media && media.bucket === "private") {
        if (!deps.storage) throw new Error("ObjectStorage is required to promote blog media");
        promotions.push(await promoteStagedMedia(tx, deps.storage, { ...media, attached: true }));
      }
    }

    const localePatch =
      input.locale === "fa"
        ? {
            statusFa: "published" as const,
            publishedAtFa: before.publishedAtFa ?? now,
            contentUpdatedAtFa: now,
          }
        : {
            statusEn: "published" as const,
            publishedAtEn: before.publishedAtEn ?? now,
            contentUpdatedAtEn: now,
          };

    await blogRepo.updateBlogArticleFields(tx, id, {
      everPublished: true,
      ...localePatch,
      updatedAt: now,
    });

    return {
      result: undefined,
      audit: {
        action: "blog_article.publish",
        entityType: "blog_article",
        entityId: id,
        changeSummary: { slug: before.slug, locale: input.locale },
      },
    };
  });

  if (deps.storage) {
    for (const promotion of promotions) await discardStagingCopy(deps.storage, promotion);
  }
  (deps.evictCache ?? evictBlogPageCache)();
  return buildArticleDetail(deps.db, id, deps.mediaBaseUrl);
}

export async function unpublishAdminBlogArticle(
  deps: AdminBlogDeps,
  context: AuditContext,
  id: string,
  input: AdminBlogArticleLocaleActionInput,
): Promise<AdminBlogArticleDetail> {
  const now = (deps.now ?? (() => new Date()))();

  await auditedTransaction(deps.db, context, async (tx) => {
    const before = await blogRepo.findBlogArticleById(tx, id);
    if (!before) throw notFound();

    if (before.updatedAt.toISOString() !== input.updatedAt) {
      const current = await buildArticleDetail(tx, id, deps.mediaBaseUrl);
      throw staleContent(current as unknown as Record<string, unknown>);
    }

    await blogRepo.updateBlogArticleFields(tx, id, {
      ...(input.locale === "fa" ? { statusFa: "draft" as const } : { statusEn: "draft" as const }),
      updatedAt: now,
    });

    return {
      result: undefined,
      audit: {
        action: "blog_article.unpublish",
        entityType: "blog_article",
        entityId: id,
        changeSummary: { slug: before.slug, locale: input.locale },
      },
    };
  });

  (deps.evictCache ?? evictBlogPageCache)();
  return buildArticleDetail(deps.db, id, deps.mediaBaseUrl);
}

export async function deleteAdminBlogArticle(deps: AdminBlogDeps, context: AuditContext, id: string): Promise<void> {
  await auditedTransaction(deps.db, context, async (tx) => {
    const before = await blogRepo.findBlogArticleById(tx, id);
    if (!before) throw notFound();

    const wasPublishedLocales: Locale[] = [];
    if (before.statusFa === "published") wasPublishedLocales.push("fa");
    if (before.statusEn === "published") wasPublishedLocales.push("en");

    await blogRepo.deleteBlogArticle(tx, id);

    return {
      result: undefined,
      audit: {
        action: "blog_article.delete",
        entityType: "blog_article",
        entityId: id,
        changeSummary: {
          ...(before.slug ? { slug: before.slug } : {}),
          wasPublishedLocales,
        },
      },
    };
  });

  (deps.evictCache ?? evictBlogPageCache)();
}

export async function searchAdminBlogPerfumes(
  { db, mediaBaseUrl }: AdminBlogDeps,
  query: AdminBlogPerfumePickerQuery,
): Promise<{ items: AdminBlogPerfumePickerItem[] }> {
  const normalized = query.q ? normalizeSearchText(query.q) : "";
  const rows = await blogRepo.searchBlogPerfumes(db, {
    pattern: normalized ? containsPattern(normalized) : undefined,
    limit: 20,
  });
  return { items: rows.map((row) => toPerfumePickerItem(row, mediaBaseUrl)) };
}
