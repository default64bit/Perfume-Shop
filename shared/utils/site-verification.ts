export interface SiteVerificationConfig {
  enamadCode?: string;
  googleSiteVerification?: string;
  bingSiteVerification?: string;
}

export type SiteVerificationMetaTag = {
  name: string;
  content: string;
};

/**
 * Builds `<meta>` verification tags for Enamad, Google Search Console (`google-site-verification`),
 * and Bing Webmaster Tools (`msvalidate.01`). Trims values and omits blank entries
 * (`.specs/seo-and-performance/spec.md`).
 */
export function buildVerificationMetaTags(config: SiteVerificationConfig): SiteVerificationMetaTag[] {
  const tags: SiteVerificationMetaTag[] = [];
  const enamad = config.enamadCode?.trim();
  if (enamad) tags.push({ name: "enamad", content: enamad });
  const google = config.googleSiteVerification?.trim();
  if (google) tags.push({ name: "google-site-verification", content: google });
  const bing = config.bingSiteVerification?.trim();
  if (bing) tags.push({ name: "msvalidate.01", content: bing });
  return tags;
}
