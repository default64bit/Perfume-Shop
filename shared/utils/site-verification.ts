export interface SiteVerificationConfig {
  /** Nitro's `destr` coerces all-digit env vars (such as Enamad codes) to `number` at runtime. */
  enamadCode?: string | number | null;
  googleSiteVerification?: string | number | null;
  bingSiteVerification?: string | number | null;
}

export type SiteVerificationMetaTag = {
  name: string;
  content: string;
};

function normalizeToken(value: string | number | null | undefined): string {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "string") return value.trim();
  return "";
}

/**
 * Builds `<meta>` verification tags for Enamad, Google Search Console (`google-site-verification`),
 * and Bing Webmaster Tools (`msvalidate.01`). Trims values, safely handles numeric env values
 * coerced by Nitro/`destr`, and omits blank entries (`.specs/seo-and-performance/spec.md`).
 */
export function buildVerificationMetaTags(config: SiteVerificationConfig): SiteVerificationMetaTag[] {
  const tags: SiteVerificationMetaTag[] = [];
  const enamad = normalizeToken(config.enamadCode);
  if (enamad) tags.push({ name: "enamad", content: enamad });
  const google = normalizeToken(config.googleSiteVerification);
  if (google) tags.push({ name: "google-site-verification", content: google });
  const bing = normalizeToken(config.bingSiteVerification);
  if (bing) tags.push({ name: "msvalidate.01", content: bing });
  return tags;
}
