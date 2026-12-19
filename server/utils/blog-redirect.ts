import type { Locale } from "../../shared/constants/database-enums";
import type { Executor } from "../database/types";
import { resolveHistoricalArticleSlug, resolveHistoricalCategorySlug } from "../repositories/public-blog.repository";

/** Dynamic blog 301s must carry max-age=300 so reclaimed slugs are never heuristically cached forever (RFC 9110). */
export const BLOG_REDIRECT_CACHE_CONTROL = "public, max-age=300";

const CATEGORY_PATH = /^(\/en)?\/blog\/category\/([^/]+)\/?$/;
const ARTICLE_PATH = /^(\/en)?\/blog\/([^/]+)\/?$/;

function extractValidPageQuery(search: string): string {
  if (!search) return "";
  const params = new URLSearchParams(search);
  const rawPage = params.get("page");
  if (!rawPage || !/^[1-9]\d*$/.test(rawPage)) return "";
  const page = Number(rawPage);
  if (!Number.isSafeInteger(page) || page < 2) return "";
  return `?page=${page}`;
}

/**
 * Resolves permanent 301 redirects for historical Blog category and Article slugs
 * (`.specs/blog/spec.md` "Permanent 301 redirects on Article and Category slug changes"):
 * - Historical category slug -> `/blog/category/{current}` (or `/en/blog/category/{current}`), preserving valid `?page=N`.
 * - Historical article slug -> `/blog/{current}` (or `/en/blog/{current}`) ONLY while that locale is currently published;
 *   returns null when unpublished (so the page renders 404, never redirecting to a 404).
 */
export async function resolveBlogRedirect(db: Executor, pathname: string, search: string): Promise<string | null> {
  const categoryMatch = CATEGORY_PATH.exec(pathname);
  if (categoryMatch) {
    let slug: string;
    try {
      slug = decodeURIComponent(categoryMatch[2]!);
    } catch {
      return null;
    }
    const current = await resolveHistoricalCategorySlug(db, slug);
    if (!current || current === slug) return null;
    const prefix = categoryMatch[1] ?? "";
    return `${prefix}/blog/category/${encodeURIComponent(current)}${extractValidPageQuery(search)}`;
  }

  const articleMatch = ARTICLE_PATH.exec(pathname);
  if (articleMatch) {
    let slug: string;
    try {
      slug = decodeURIComponent(articleMatch[2]!);
    } catch {
      return null;
    }
    if (slug === "category") return null;
    const prefix = articleMatch[1] ?? "";
    const locale: Locale = prefix === "/en" ? "en" : "fa";
    const current = await resolveHistoricalArticleSlug(db, slug, locale);
    if (!current || current === slug) return null;
    return `${prefix}/blog/${encodeURIComponent(current)}`;
  }

  return null;
}
