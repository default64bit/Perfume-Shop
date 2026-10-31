import type { Db } from "../database/types";
import { OFFERS_LIMIT, type LandingSectionData, type Offer } from "../../shared/schemas/landing";
import * as repository from "../repositories/landing-offers.repository";
import { publicMediaUrl } from "../utils/media-url";

export interface OffersDeps {
  db: Db;
  mediaBaseUrl: string;
  now?: () => Date;
}

function toOffer(record: repository.OfferRecord, mediaBaseUrl: string): Offer {
  const hasImage = record.imageObjectKey && record.imageWidth && record.imageHeight;
  return {
    id: record.id,
    title: { fa: record.titleFa, en: record.titleEn },
    subtitle: record.subtitleFa && record.subtitleEn ? { fa: record.subtitleFa, en: record.subtitleEn } : null,
    percentage: record.percentage,
    image: hasImage
      ? { url: publicMediaUrl(mediaBaseUrl, record.imageObjectKey!), width: record.imageWidth!, height: record.imageHeight!, alt: { fa: record.imageAltFa ?? "", en: record.imageAltEn ?? "" } }
      : null,
  };
}

/**
 * Landing Offers (promotions spec "Landing Offers"): the ticker and banner lists, each at most 10 active
 * Promotions with the matching switch on that the shop would list a perfume for. The ticker needs only the title.
 */
export async function buildOffersSection({ db, mediaBaseUrl, now = () => new Date() }: OffersDeps): Promise<LandingSectionData["offers"]> {
  const at = now();
  const [ticker, banners] = await Promise.all([repository.activeOffers(db, "marquee", at, OFFERS_LIMIT), repository.activeOffers(db, "banner", at, OFFERS_LIMIT)]);
  return { ticker: ticker.map((record) => toOffer(record, mediaBaseUrl)), banners: banners.map((record) => toOffer(record, mediaBaseUrl)) };
}
