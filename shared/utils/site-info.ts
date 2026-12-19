import type { SiteInfo } from "../schemas/site-info";

export interface SiteInfoVisibility {
  contact: boolean;
  social: boolean;
  faq: boolean;
  blog: { fa: boolean; en: boolean };
}

/** What the shell shows. An absent feed (loading is handled by callers; failure) hides every optional part. */
export function siteInfoVisibility(info: SiteInfo | undefined): SiteInfoVisibility {
  if (!info) return { contact: false, social: false, faq: false, blog: { fa: false, en: false } };
  const c = info.contact;
  return {
    contact: !!(c && (c.phone || c.email || c.hours || c.address)) || !!info.links?.messaging?.length,
    social: !!info.links?.social?.length,
    faq: info.hasFaqs,
    blog: {
      fa: Boolean(info.hasBlogArticles?.fa),
      en: Boolean(info.hasBlogArticles?.en),
    },
  };
}

/** Active-locale hours and address only; the other locale's text is never substituted. The maps link rides with the active address and is dropped when that language has none. */
export function localizedContact(info: SiteInfo | undefined, locale: "fa" | "en") {
  const c = info?.contact;
  const hours = c?.hours?.[locale];
  const address = c?.address?.[locale];
  const mapsUrl = address ? c?.mapsUrl : undefined;
  return { ...(hours && { hours }), ...(address && { address }), ...(mapsUrl && { mapsUrl }) };
}
