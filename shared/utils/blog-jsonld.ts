import type { Locale } from "../constants/database-enums";

const BRAND_NAME: Record<Locale, string> = {
  fa: "پیدا",
  en: "Peyda",
};

const IN_LANGUAGE: Record<Locale, string> = {
  fa: "fa-IR",
  en: "en",
};

const stripTrailingSlashes = (origin: string) => origin.replace(/\/+$/, "");

export interface BlogPostingJsonLdInput {
  title: string;
  shortDescription: string;
  seoTitle?: string | null;
  metaDescription?: string | null;
  categoryName: string;
  cover: {
    url: string;
    width: number;
    height: number;
  };
  publishedAt: string;
  contentUpdatedAt: string;
  locale: Locale;
  url: string;
  origin: string;
  logoUrl?: string;
}

export interface BreadcrumbItemInput {
  name: string;
  item?: string;
}

/**
 * Serializes a JSON-LD object for inline `<script type="application/ld+json">` embedding, escaping
 * every `<` as `\u003c` so user/editorial text can never break out of the script element (ADR-0025).
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replaceAll("<", "\\u003c");
}

/**
 * Manual schema.org `BlogPosting` structured data for published Blog Articles
 * (.specs/seo-and-performance/spec.md). Single-brand attribution to Peyda (`Organization`);
 * always emits both `datePublished` and `dateModified`.
 */
export function buildBlogPostingJsonLd(input: BlogPostingJsonLdInput): Record<string, unknown> {
  const baseOrigin = stripTrailingSlashes(input.origin);
  const organization: Record<string, unknown> = {
    "@type": "Organization",
    name: BRAND_NAME[input.locale],
    url: baseOrigin,
  };
  const publisher: Record<string, unknown> = {
    ...organization,
    ...(input.logoUrl ? { logo: { "@type": "ImageObject", url: input.logoUrl } } : {}),
  };

  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: input.seoTitle?.trim() || input.title,
    description: input.metaDescription?.trim() || input.shortDescription,
    image: {
      "@type": "ImageObject",
      url: input.cover.url,
      width: input.cover.width,
      height: input.cover.height,
    },
    datePublished: input.publishedAt,
    dateModified: input.contentUpdatedAt,
    inLanguage: IN_LANGUAGE[input.locale],
    articleSection: input.categoryName,
    author: organization,
    publisher,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": input.url,
    },
    url: input.url,
  };
}

/**
 * Manual schema.org `BreadcrumbList` structured data for Blog listing, category, and Article pages.
 */
export function buildBlogBreadcrumbJsonLd(items: readonly BreadcrumbItemInput[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((entry, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: entry.name,
      ...(entry.item ? { item: entry.item } : {}),
    })),
  };
}

/**
 * Reciprocal `hreflang` alternates for a published Blog Article (.specs/seo-and-performance/spec.md):
 * returns `fa-IR`, `en`, and `x-default` when both locales are published, and `[]` when single-locale
 * (never pointing `hreflang` at an unpublished 404 sibling).
 */
export function blogArticleAlternates(
  slug: string,
  origin: string,
  siblingPublished: boolean,
): { hreflang: string; href: string }[] {
  if (!siblingPublished) return [];
  const base = stripTrailingSlashes(origin);
  const path = `/blog/${encodeURIComponent(slug)}`;
  const fa = `${base}${path}`;
  return [
    { hreflang: "fa-IR", href: fa },
    { hreflang: "en", href: `${base}/en${path}` },
    { hreflang: "x-default", href: fa },
  ];
}

/** Reciprocal `hreflang` alternates for an indexable locale-neutral blog path (e.g. `/blog` or `/blog/category/guides`). */
export function blogPathAlternates(path: string, origin: string): { hreflang: string; href: string }[] {
  const base = stripTrailingSlashes(origin);
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const fa = `${base}${normalized}`;
  return [
    { hreflang: "fa-IR", href: fa },
    { hreflang: "en", href: `${base}/en${normalized}` },
    { hreflang: "x-default", href: fa },
  ];
}
