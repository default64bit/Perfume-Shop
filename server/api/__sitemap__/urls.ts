import { publishedSlugs } from "../../repositories/catalog-detail.repository";

// Sitemap source: the current-slug URL of every published perfume in both locales (seo-and-performance
// "Shop catalog indexing"). Drafts, archived perfumes and historical slugs are never listed.
export default defineSitemapEventHandler(async () => {
  const rows = await publishedSlugs(useDb());
  return rows.flatMap(({ slug, updatedAt }) => {
    const path = `/perfume/${encodeURIComponent(slug)}`;
    const lastmod = updatedAt.toISOString();
    return [
      { loc: path, lastmod },
      { loc: `/en${path}`, lastmod },
    ];
  });
});
