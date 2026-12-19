import type { Db } from "../database/types";
import { siteInfoSchema, type SiteInfo } from "../../shared/schemas/site-info";
import * as publicBlogRepo from "../repositories/public-blog.repository";
import * as repository from "../repositories/site-info.repository";

export interface SiteInfoSource {
  contact: {
    supportPhone: string | null;
    supportEmail: string | null;
    businessHoursFa: string | null;
    businessHoursEn: string | null;
    physicalAddressFa: string | null;
    physicalAddressEn: string | null;
    mapsUrl: string | null;
  } | null;
  links: { group: string; platform: string; url: string; position: number }[];
  faqCount: number;
  hasBlogArticles?: { fa: boolean; en: boolean };
}

const clean = (value: string | null | undefined) => value?.trim() || undefined;
const isHttpUrl = (value: string) => /^https?:\/\//i.test(value.trim());

/** Only configured values; an absent locale stays absent (the client never substitutes the other). */
function perLocale(fa: string | null, en: string | null) {
  const result = { ...(clean(fa) && { fa: clean(fa) }), ...(clean(en) && { en: clean(en) }) };
  return Object.keys(result).length ? result : undefined;
}

export function toSiteInfo(source: SiteInfoSource): SiteInfo {
  const c = source.contact;
  const address = c ? perLocale(c.physicalAddressFa, c.physicalAddressEn) : undefined;
  const mapsUrl = c && address && clean(c.mapsUrl) && isHttpUrl(c.mapsUrl!) ? clean(c.mapsUrl) : undefined;
  const contact = c
    ? {
        ...(clean(c.supportPhone) && { phone: clean(c.supportPhone) }),
        ...(clean(c.supportEmail) && { email: clean(c.supportEmail) }),
        ...(perLocale(c.businessHoursFa, c.businessHoursEn) && { hours: perLocale(c.businessHoursFa, c.businessHoursEn) }),
        ...(address && { address }),
        ...(mapsUrl && { mapsUrl }),
      }
    : {};

  const group = (name: "messaging" | "social") =>
    source.links
      .filter((link) => link.group === name && clean(link.platform) && isHttpUrl(link.url))
      .sort((a, b) => a.position - b.position)
      .map((link) => ({ platform: link.platform.trim(), url: link.url.trim() }));
  const messaging = group("messaging");
  const social = group("social");

  return siteInfoSchema.parse({
    ...(Object.keys(contact).length && { contact }),
    ...((messaging.length || social.length) && {
      links: { ...(messaging.length && { messaging }), ...(social.length && { social }) },
    }),
    hasFaqs: source.faqCount > 0,
    hasBlogArticles: source.hasBlogArticles ?? { fa: false, en: false },
  });
}

export async function getSiteInfo(deps: { db: Db }): Promise<SiteInfo> {
  const [contact, links, faqCount, hasBlogArticles] = await Promise.all([
    repository.findContact(deps.db),
    repository.listContactLinks(deps.db),
    repository.countFaqs(deps.db),
    publicBlogRepo.hasPublishedBlogArticlesByLocale(deps.db),
  ]);
  return toSiteInfo({ contact, links, faqCount, hasBlogArticles });
}
