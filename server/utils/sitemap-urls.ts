import type { Executor } from "../database/types";
import { publishedSlugs } from "../repositories/catalog-detail.repository";
import { listPublishedBlogSitemapData } from "../repositories/public-blog.repository";

export interface SitemapAlternative {
  hreflang: string;
  href: string;
}

export interface SitemapUrlEntry {
  loc: string;
  lastmod?: string;
  alternatives?: SitemapAlternative[];
  _sitemap?: string;
}

const stripTrailingSlashes = (url: string) => url.replace(/\/+$/, "");

/**
 * Builds the dynamic sitemap entries for published Perfumes and published Blog pages
 * (`.specs/seo-and-performance/spec.md` "Automatic sitemap"):
 * - Bilingual Blog Articles emit explicit `alternatives` (`fa-IR`, `en`, `x-default`).
 * - Single-locale Blog Articles emit an absolute `loc` + explicit `_sitemap` with no `alternatives`
 *   so `@nuxtjs/sitemap` never generates broken `<xhtml:link>` tags pointing to an unpublished 404 sibling.
 * - Drafts, unpublished locales, deleted Articles, historical slugs, `?page=2+`, and query variants are never listed.
 */
export async function buildSitemapUrls(db: Executor, siteUrl: string): Promise<SitemapUrlEntry[]> {
  const base = stripTrailingSlashes(siteUrl);
  const [perfumeRows, blog] = await Promise.all([
    publishedSlugs(db),
    listPublishedBlogSitemapData(db),
  ]);

  const entries: SitemapUrlEntry[] = [];

  for (const { slug, updatedAt } of perfumeRows) {
    const path = `/perfume/${encodeURIComponent(slug)}`;
    const lastmod = updatedAt.toISOString();
    entries.push({ loc: path, lastmod }, { loc: `/en${path}`, lastmod });
  }

  if (blog.hasFa) entries.push({ loc: "/blog" });
  if (blog.hasEn) entries.push({ loc: "/en/blog" });

  for (const cat of blog.categories) {
    const path = `/blog/category/${encodeURIComponent(cat.slug)}`;
    if (cat.hasFa) entries.push({ loc: path });
    if (cat.hasEn) entries.push({ loc: `/en${path}` });
  }

  for (const article of blog.articles) {
    const encoded = encodeURIComponent(article.slug);
    const faPath = `/blog/${encoded}`;
    const enPath = `/en/blog/${encoded}`;
    const faPublished = article.statusFa === "published";
    const enPublished = article.statusEn === "published";

    if (faPublished && enPublished) {
      const faHref = base ? `${base}${faPath}` : faPath;
      const enHref = base ? `${base}${enPath}` : enPath;
      const alternatives: SitemapAlternative[] = [
        { hreflang: "fa-IR", href: faHref },
        { hreflang: "en", href: enHref },
        { hreflang: "x-default", href: faHref },
      ];
      entries.push(
        {
          loc: faPath,
          ...(article.contentUpdatedAtFa ? { lastmod: article.contentUpdatedAtFa.toISOString() } : {}),
          alternatives,
        },
        {
          loc: enPath,
          ...(article.contentUpdatedAtEn ? { lastmod: article.contentUpdatedAtEn.toISOString() } : {}),
          alternatives,
        },
      );
    } else if (faPublished) {
      entries.push({
        loc: base ? `${base}${faPath}` : faPath,
        ...(article.contentUpdatedAtFa ? { lastmod: article.contentUpdatedAtFa.toISOString() } : {}),
        _sitemap: "fa-IR",
      });
    } else if (enPublished) {
      entries.push({
        loc: base ? `${base}${enPath}` : enPath,
        ...(article.contentUpdatedAtEn ? { lastmod: article.contentUpdatedAtEn.toISOString() } : {}),
        _sitemap: "en",
      });
    }
  }

  return entries;
}
