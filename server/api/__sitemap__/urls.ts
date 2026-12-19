import { buildSitemapUrls } from "../../utils/sitemap-urls";

// Dynamic sitemap source: published Perfumes plus published Blog listing, category, and Article URLs
// (`.specs/seo-and-performance/spec.md`). Drafts, archived perfumes, unpublished locales, and historical
// slugs are never listed.
export default defineSitemapEventHandler(async (event) => {
  const siteUrl = useRuntimeConfig(event).public.siteUrl ?? "";
  return buildSitemapUrls(useDb(), siteUrl);
});
