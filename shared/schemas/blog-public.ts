import { z } from "zod";
import { LOCALES } from "../constants/database-enums";
import { blogBodySchema } from "./blog-body";
import { perfumeCardSchema } from "./perfume-card";

const BLOG_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** `GET /api/v1/public/blog/articles?locale=fa|en&category=<slug>&page=<int>` (.specs/blog/spec.md). */
export const publicBlogArticlesQuerySchema = z.object({
  locale: z.enum(LOCALES).default("fa"),
  category: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined))
    .refine((value) => value === undefined || (value.length <= 80 && BLOG_SLUG_PATTERN.test(value)), "invalid_slug"),
  page: z.coerce.number().int().min(1).default(1),
});
export type PublicBlogArticlesQuery = z.output<typeof publicBlogArticlesQuerySchema>;

/** `GET /api/v1/public/blog/articles/{slug}?locale=fa|en` (.specs/blog/spec.md). */
export const publicBlogArticleDetailQuerySchema = z.object({
  locale: z.enum(LOCALES).default("fa"),
});
export type PublicBlogArticleDetailQuery = z.output<typeof publicBlogArticleDetailQuerySchema>;

export const publicBlogCategorySchema = z.object({
  id: z.string().uuid(),
  slug: z.string().min(1),
  name: z.string().min(1),
});
export type PublicBlogCategory = z.infer<typeof publicBlogCategorySchema>;

export const publicBlogCoverSchema = z.object({
  url: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  alt: z.string().min(1),
});
export type PublicBlogCover = z.infer<typeof publicBlogCoverSchema>;

export const publicBlogMediaEntrySchema = z.object({
  url: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type PublicBlogMediaEntry = z.infer<typeof publicBlogMediaEntrySchema>;

export const publicBlogArticleSummarySchema = z.object({
  id: z.string().uuid(),
  slug: z.string().min(1),
  title: z.string().min(1),
  shortDescription: z.string().min(1),
  publishedAt: z.string().datetime(),
  contentUpdatedAt: z.string().datetime(),
  category: publicBlogCategorySchema,
  cover: publicBlogCoverSchema,
});
export type PublicBlogArticleSummary = z.infer<typeof publicBlogArticleSummarySchema>;

export const publicBlogArticlesResponseSchema = z.object({
  items: z.array(publicBlogArticleSummarySchema),
  categories: z.array(publicBlogCategorySchema),
  activeCategory: publicBlogCategorySchema.nullable(),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  totalPages: z.number().int().min(0),
});
export type PublicBlogArticlesResponse = z.infer<typeof publicBlogArticlesResponseSchema>;

export const publicBlogArticleDetailSchema = z.object({
  id: z.string().uuid(),
  slug: z.string().min(1),
  category: publicBlogCategorySchema,
  cover: publicBlogCoverSchema,
  title: z.string().min(1),
  shortDescription: z.string().min(1),
  seoTitle: z.string().nullable(),
  metaDescription: z.string().nullable(),
  publishedAt: z.string().datetime(),
  contentUpdatedAt: z.string().datetime(),
  siblingPublished: z.boolean(),
  body: blogBodySchema,
  media: z.record(z.string().uuid(), publicBlogMediaEntrySchema),
  perfumes: z.record(z.string().uuid(), perfumeCardSchema),
});
export type PublicBlogArticleDetail = z.infer<typeof publicBlogArticleDetailSchema>;
