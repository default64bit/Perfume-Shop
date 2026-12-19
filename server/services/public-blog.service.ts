import type { Locale } from "../../shared/constants/database-enums";
import { extractBlogBodyMediaIds, extractBlogBodyPerfumeRefs } from "../../shared/schemas/blog-body";
import type {
  PublicBlogArticleDetail,
  PublicBlogArticlesQuery,
  PublicBlogArticlesResponse,
  PublicBlogCategory,
  PublicBlogMediaEntry,
} from "../../shared/schemas/blog-public";
import type { PerfumeCard } from "../../shared/schemas/perfume-card";
import { blogPageRange } from "../../shared/utils/blog-pagination";
import type { Db } from "../database/types";
import * as publicBlogRepo from "../repositories/public-blog.repository";
import { DomainError } from "../utils/domain-errors";
import { publicMediaUrl } from "../utils/media-url";
import { perfumeCards } from "./perfume-cards";

export interface PublicBlogDeps {
  db: Db;
  mediaBaseUrl: string;
  now?: () => Date;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");

const localizeCategory = (row: { id: string; slug: string; nameFa: string; nameEn: string }, locale: Locale): PublicBlogCategory => ({
  id: row.id,
  slug: row.slug,
  name: locale === "fa" ? row.nameFa : row.nameEn,
});

export async function listPublicBlogArticles(
  { db, mediaBaseUrl }: PublicBlogDeps,
  query: PublicBlogArticlesQuery,
): Promise<PublicBlogArticlesResponse> {
  let activeCategory: PublicBlogCategory | null = null;
  if (query.category) {
    const found = await publicBlogRepo.findPublicBlogCategoryBySlug(db, query.category);
    if (!found) throw notFound();
    activeCategory = localizeCategory(found, query.locale);
  }

  const { limit, offset } = blogPageRange(query.page, 0);
  const [{ rows, total }, activeCategories] = await Promise.all([
    publicBlogRepo.listPublicBlogArticles(db, {
      locale: query.locale,
      categoryId: activeCategory?.id,
      offset,
      limit,
    }),
    publicBlogRepo.listActivePublicBlogCategories(db, query.locale),
  ]);

  const { totalPages } = blogPageRange(query.page, total);

  return {
    items: rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      shortDescription: row.shortDescription,
      publishedAt: row.publishedAt.toISOString(),
      contentUpdatedAt: row.contentUpdatedAt.toISOString(),
      category: localizeCategory(
        { id: row.categoryId, slug: row.categorySlug, nameFa: row.categoryNameFa, nameEn: row.categoryNameEn },
        query.locale,
      ),
      cover: {
        url: publicMediaUrl(mediaBaseUrl, row.coverObjectKey),
        width: row.coverWidth,
        height: row.coverHeight,
        alt: row.coverAlt,
      },
    })),
    categories: activeCategories.map((cat) => localizeCategory(cat, query.locale)),
    activeCategory,
    total,
    page: query.page,
    totalPages,
  };
}

export async function getPublicBlogArticle(
  { db, mediaBaseUrl, now = () => new Date() }: PublicBlogDeps,
  slug: string,
  locale: Locale,
): Promise<PublicBlogArticleDetail> {
  const row = await publicBlogRepo.findPublicBlogArticleBySlug(db, slug, locale);
  if (!row) throw notFound();

  const mediaIds = extractBlogBodyMediaIds(row.body);
  const perfumeIds = extractBlogBodyPerfumeRefs(row.body).allPerfumeIds;

  const [publicMediaRows, hydratedPerfumes] = await Promise.all([
    publicBlogRepo.findPublicMediaByIds(db, mediaIds),
    perfumeIds.length > 0 ? perfumeCards(db, perfumeIds, mediaBaseUrl, now()) : Promise.resolve([] as PerfumeCard[]),
  ]);

  const media: Record<string, PublicBlogMediaEntry> = {};
  for (const m of publicMediaRows) {
    media[m.id] = {
      url: publicMediaUrl(mediaBaseUrl, m.objectKey),
      width: m.width,
      height: m.height,
    };
  }

  const perfumes: Record<string, PerfumeCard> = {};
  for (const card of hydratedPerfumes) {
    perfumes[card.id] = card;
  }

  return {
    id: row.id,
    slug: row.slug,
    category: localizeCategory(
      { id: row.categoryId, slug: row.categorySlug, nameFa: row.categoryNameFa, nameEn: row.categoryNameEn },
      locale,
    ),
    cover: {
      url: publicMediaUrl(mediaBaseUrl, row.coverObjectKey),
      width: row.coverWidth,
      height: row.coverHeight,
      alt: row.coverAlt,
    },
    title: row.title,
    shortDescription: row.shortDescription,
    seoTitle: row.seoTitle,
    metaDescription: row.metaDescription,
    publishedAt: row.publishedAt.toISOString(),
    contentUpdatedAt: row.contentUpdatedAt.toISOString(),
    siblingPublished: row.siblingPublished,
    body: row.body,
    media,
    perfumes,
  };
}
