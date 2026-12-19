import { missingBlogPublishFields, type AdminBlogArticleDetail, type BlogPublishCheckInput, type BlogPublishMissingField } from "../schemas/admin-blog";
import type { BlogBodyDoc } from "../schemas/blog-body";
import type { Locale } from "../constants/database-enums";

/** What one locale tab edits (admin-blog spec "Full-page two-zone Article editor"). Strings only; empty means unset. */
export interface BlogLocaleForm {
  title: string;
  shortDescription: string;
  seoTitle: string;
  metaDescription: string;
  coverAlt: string;
  body: BlogBodyDoc | null;
}

export interface BlogCoverForm {
  mediaObjectId: string;
  previewUrl: string;
  name?: string;
  type?: string;
  size?: number;
  width?: number;
  height?: number;
}

/** The whole editor form: shared fields plus one form per locale. */
export interface BlogArticleForm {
  slug: string;
  categoryId: string;
  cover: BlogCoverForm | null;
  fa: BlogLocaleForm;
  en: BlogLocaleForm;
}

export const emptyBlogLocaleForm = (): BlogLocaleForm => ({ title: "", shortDescription: "", seoTitle: "", metaDescription: "", coverAlt: "", body: null });
export const emptyBlogArticleForm = (): BlogArticleForm => ({ slug: "", categoryId: "", cover: null, fa: emptyBlogLocaleForm(), en: emptyBlogLocaleForm() });

/** The form of a loaded Article. */
export function blogFormFromDetail(detail: AdminBlogArticleDetail): BlogArticleForm {
  const cover = detail.coverMediaObjectId ? detail.media[detail.coverMediaObjectId] : undefined;
  return {
    slug: detail.slug ?? "",
    categoryId: detail.categoryId ?? "",
    cover: detail.coverMediaObjectId ? { mediaObjectId: detail.coverMediaObjectId, previewUrl: cover?.url ?? "", width: cover?.width, height: cover?.height } : null,
    fa: { title: detail.titleFa ?? "", shortDescription: detail.shortDescriptionFa ?? "", seoTitle: detail.seoTitleFa ?? "", metaDescription: detail.metaDescriptionFa ?? "", coverAlt: detail.coverAltFa ?? "", body: detail.bodyFa },
    en: { title: detail.titleEn ?? "", shortDescription: detail.shortDescriptionEn ?? "", seoTitle: detail.seoTitleEn ?? "", metaDescription: detail.metaDescriptionEn ?? "", coverAlt: detail.coverAltEn ?? "", body: detail.bodyEn },
  };
}

const orNull = (value: string) => (value.trim() === "" ? null : value.trim());

/** The create / save request body for a form (a save adds `updatedAt`). Blank strings become `null`. */
export function blogPayloadFromForm(form: BlogArticleForm): Record<string, unknown> {
  return {
    slug: orNull(form.slug),
    categoryId: orNull(form.categoryId),
    coverMediaObjectId: form.cover?.mediaObjectId ?? null,
    titleFa: orNull(form.fa.title),
    shortDescriptionFa: orNull(form.fa.shortDescription),
    seoTitleFa: orNull(form.fa.seoTitle),
    metaDescriptionFa: orNull(form.fa.metaDescription),
    coverAltFa: orNull(form.fa.coverAlt),
    bodyFa: form.fa.body,
    titleEn: orNull(form.en.title),
    shortDescriptionEn: orNull(form.en.shortDescription),
    seoTitleEn: orNull(form.en.seoTitle),
    metaDescriptionEn: orNull(form.en.metaDescription),
    coverAltEn: orNull(form.en.coverAlt),
    bodyEn: form.en.body,
  };
}

/** Publish readiness of one locale for the form as it stands (the same rules as the server's `422 incomplete_article`). */
export function blogMissingFields(form: BlogArticleForm, locale: Locale): BlogPublishMissingField[] {
  const payload = blogPayloadFromForm(form) as unknown as BlogPublishCheckInput;
  return missingBlogPublishFields(payload, locale);
}

/** The effective SEO snippet of a locale: the SEO title / meta description, falling back to the title / short description. */
export function blogSeoSnippet(form: BlogArticleForm, locale: Locale) {
  const part = form[locale];
  return {
    title: part.seoTitle.trim() || part.title.trim(),
    description: part.metaDescription.trim() || part.shortDescription.trim(),
    path: form.slug.trim() ? (locale === "en" ? `/en/blog/${form.slug.trim()}` : `/blog/${form.slug.trim()}`) : "",
  };
}
