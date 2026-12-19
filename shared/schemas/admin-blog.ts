import { z } from "zod";
import {
  BLOG_LOCALE_STATUSES,
  LOCALES,
  type PERFUME_AVAILABILITIES,
  type PERFUME_STATUSES,
  type BlogLocaleStatus,
  type Locale,
} from "../constants/database-enums";
import { adminListQuerySchema } from "./admin-list";
import { blogBodySchema, findBlankInlineImageAlts, hasBlogBodyVisibleContent, type BlogBodyDoc } from "./blog-body";

export const BLOG_CATEGORY_NAME_MAX_LENGTH = 80;
export const BLOG_CATEGORY_SLUG_MAX_LENGTH = 80;
export const BLOG_ARTICLE_SLUG_MAX_LENGTH = 120;
export const BLOG_ARTICLE_TITLE_MAX_LENGTH = 160;
export const BLOG_ARTICLE_SHORT_DESC_MIN_LENGTH = 20;
export const BLOG_ARTICLE_SHORT_DESC_MAX_LENGTH = 300;
export const BLOG_ARTICLE_SEO_TITLE_MAX_LENGTH = 120;
export const BLOG_ARTICLE_META_DESC_MAX_LENGTH = 300;
export const BLOG_ARTICLE_COVER_ALT_MAX_LENGTH = 150;

export const ADMIN_BLOG_STATUS_FILTERS = [
  "all",
  "published",
  "draft",
  "fa_published",
  "en_published",
  "missing_translation",
] as const;
export type AdminBlogStatusFilter = (typeof ADMIN_BLOG_STATUS_FILTERS)[number];

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null));

const optionalSlug = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : null))
  .refine((value) => value === null || (value.length <= BLOG_ARTICLE_SLUG_MAX_LENGTH && SLUG_PATTERN.test(value)), "invalid_slug");

const optionalUuid = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : null))
  .refine((value) => value === null || z.string().uuid().safeParse(value).success, "invalid_uuid");

// ---------------------------------------------------------------------------
// Blog categories
// ---------------------------------------------------------------------------

export const adminBlogCategoriesQuerySchema = adminListQuerySchema;
export type AdminBlogCategoriesQuery = z.output<typeof adminBlogCategoriesQuerySchema>;

export const adminBlogCategoryInputSchema = z.object({
  nameFa: z.string().trim().min(1).max(BLOG_CATEGORY_NAME_MAX_LENGTH),
  nameEn: z.string().trim().min(1).max(BLOG_CATEGORY_NAME_MAX_LENGTH),
  slug: z.string().trim().min(1).max(BLOG_CATEGORY_SLUG_MAX_LENGTH).regex(SLUG_PATTERN, "invalid_slug"),
});
export type AdminBlogCategoryInput = z.output<typeof adminBlogCategoryInputSchema>;

export interface AdminBlogCategoryRow {
  id: string;
  nameFa: string;
  nameEn: string;
  slug: string;
  articleCount: number;
  updatedAt: string;
}

export interface AdminBlogCategoriesList {
  items: AdminBlogCategoryRow[];
  total: number;
  page: number;
  pageSize: number;
}

// ---------------------------------------------------------------------------
// Blog articles
// ---------------------------------------------------------------------------

export const adminBlogArticlesQuerySchema = adminListQuerySchema.extend({
  category: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined))
    .refine((value) => value === undefined || z.string().uuid().safeParse(value).success, "invalid_uuid"),
  status: z.enum(ADMIN_BLOG_STATUS_FILTERS).default("all"),
});
export type AdminBlogArticlesQuery = z.output<typeof adminBlogArticlesQuerySchema>;

const articleFieldsShape = {
  slug: optionalSlug,
  categoryId: optionalUuid,
  coverMediaObjectId: optionalUuid,
  titleFa: optionalTrimmed(BLOG_ARTICLE_TITLE_MAX_LENGTH),
  shortDescriptionFa: optionalTrimmed(BLOG_ARTICLE_SHORT_DESC_MAX_LENGTH),
  seoTitleFa: optionalTrimmed(BLOG_ARTICLE_SEO_TITLE_MAX_LENGTH),
  metaDescriptionFa: optionalTrimmed(BLOG_ARTICLE_META_DESC_MAX_LENGTH),
  coverAltFa: optionalTrimmed(BLOG_ARTICLE_COVER_ALT_MAX_LENGTH),
  bodyFa: blogBodySchema.nullable().optional().transform((v) => v ?? null),
  titleEn: optionalTrimmed(BLOG_ARTICLE_TITLE_MAX_LENGTH),
  shortDescriptionEn: optionalTrimmed(BLOG_ARTICLE_SHORT_DESC_MAX_LENGTH),
  seoTitleEn: optionalTrimmed(BLOG_ARTICLE_SEO_TITLE_MAX_LENGTH),
  metaDescriptionEn: optionalTrimmed(BLOG_ARTICLE_META_DESC_MAX_LENGTH),
  coverAltEn: optionalTrimmed(BLOG_ARTICLE_COVER_ALT_MAX_LENGTH),
  bodyEn: blogBodySchema.nullable().optional().transform((v) => v ?? null),
};

const requireAtLeastOneTitle = (
  value: { titleFa: string | null; titleEn: string | null },
  ctx: z.RefinementCtx,
) => {
  if (!value.titleFa && !value.titleEn) {
    ctx.addIssue({ code: "custom", path: ["titleFa"], message: "at_least_one_title_required" });
  }
};

export const adminBlogArticleCreateSchema = z.object(articleFieldsShape).superRefine(requireAtLeastOneTitle);
export type AdminBlogArticleCreateInput = z.output<typeof adminBlogArticleCreateSchema>;

export const adminBlogArticleUpdateSchema = z
  .object({
    ...articleFieldsShape,
    updatedAt: z.string().datetime(),
  })
  .superRefine(requireAtLeastOneTitle);
export type AdminBlogArticleUpdateInput = z.output<typeof adminBlogArticleUpdateSchema>;

export const adminBlogArticleLocaleActionSchema = z.object({
  locale: z.enum(LOCALES),
  updatedAt: z.string().datetime(),
});
export type AdminBlogArticleLocaleActionInput = z.output<typeof adminBlogArticleLocaleActionSchema>;

export const adminBlogPerfumePickerQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => (value ? value : undefined)),
});
export type AdminBlogPerfumePickerQuery = z.output<typeof adminBlogPerfumePickerQuerySchema>;

export interface AdminBlogArticleListRow {
  id: string;
  slug: string | null;
  titleFa: string | null;
  titleEn: string | null;
  statusFa: BlogLocaleStatus;
  statusEn: BlogLocaleStatus;
  category: { id: string; nameFa: string; nameEn: string; slug: string } | null;
  coverUrl: string | null;
  updatedAt: string;
}

export interface AdminBlogArticlesList {
  items: AdminBlogArticleListRow[];
  total: number;
  page: number;
  pageSize: number;
  hasCategories: boolean;
}

export interface AdminBlogMediaItem {
  id: string;
  bucket: "private" | "public";
  url: string;
  width: number;
  height: number;
  mimeType: string;
  byteSize: number;
}

export interface AdminBlogPerfumePickerItem {
  id: string;
  slug: string | null;
  nameFa: string | null;
  nameEn: string | null;
  brandName: { fa: string | null; en: string } | null;
  status: (typeof PERFUME_STATUSES)[number];
  availability: (typeof PERFUME_AVAILABILITIES)[number];
  thumbnailUrl: string | null;
  fromPriceToman: number | null;
}

export interface AdminBlogArticleDetail {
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
  publishedAtFa: string | null;
  contentUpdatedAtFa: string | null;
  statusEn: BlogLocaleStatus;
  titleEn: string | null;
  shortDescriptionEn: string | null;
  seoTitleEn: string | null;
  metaDescriptionEn: string | null;
  coverAltEn: string | null;
  bodyEn: BlogBodyDoc | null;
  publishedAtEn: string | null;
  contentUpdatedAtEn: string | null;
  historicalSlugs: string[];
  media: Record<string, AdminBlogMediaItem>;
  perfumes: Record<string, AdminBlogPerfumePickerItem>;
  createdAt: string;
  updatedAt: string;
}

export type BlogPublishMissingField =
  | "slug"
  | "categoryId"
  | "coverMediaObjectId"
  | "title"
  | "shortDescription"
  | "coverAlt"
  | "body"
  | "inlineImageAlt";

export interface BlogPublishCheckInput {
  slug: string | null;
  categoryId: string | null;
  coverMediaObjectId: string | null;
  titleFa: string | null;
  shortDescriptionFa: string | null;
  coverAltFa: string | null;
  bodyFa: BlogBodyDoc | null;
  titleEn: string | null;
  shortDescriptionEn: string | null;
  coverAltEn: string | null;
  bodyEn: BlogBodyDoc | null;
}

/**
 * Shared publish-readiness validator used by both the admin editor checklist and the server
 * publish endpoint (`422 incomplete_article`, .specs/admin-blog/spec.md).
 */
export function missingBlogPublishFields(article: BlogPublishCheckInput, locale: Locale): BlogPublishMissingField[] {
  const missing: BlogPublishMissingField[] = [];
  if (!article.slug) missing.push("slug");
  if (!article.categoryId) missing.push("categoryId");
  if (!article.coverMediaObjectId) missing.push("coverMediaObjectId");

  const title = locale === "fa" ? article.titleFa : article.titleEn;
  const shortDesc = locale === "fa" ? article.shortDescriptionFa : article.shortDescriptionEn;
  const coverAlt = locale === "fa" ? article.coverAltFa : article.coverAltEn;
  const body = locale === "fa" ? article.bodyFa : article.bodyEn;

  if (!title || title.trim().length === 0) missing.push("title");
  const trimmedDesc = shortDesc?.trim() ?? "";
  if (trimmedDesc.length < BLOG_ARTICLE_SHORT_DESC_MIN_LENGTH || trimmedDesc.length > BLOG_ARTICLE_SHORT_DESC_MAX_LENGTH) {
    missing.push("shortDescription");
  }
  if (!coverAlt || coverAlt.trim().length === 0) missing.push("coverAlt");
  if (!hasBlogBodyVisibleContent(body)) missing.push("body");
  if (findBlankInlineImageAlts(body).length > 0) missing.push("inlineImageAlt");

  return missing;
}

export { BLOG_LOCALE_STATUSES };
