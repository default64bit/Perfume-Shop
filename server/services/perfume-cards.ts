import type { Executor } from "../database/types";
import type { PerfumeCard } from "../../shared/schemas/perfume-card";
import * as repository from "../repositories/catalog-menu.repository";

/** Public image URL = the public bucket's base URL plus the object key. */
export function mediaUrl(mediaBaseUrl: string, objectKey: string): string {
  return `${mediaBaseUrl.replace(/\/+$/, "")}/${objectKey.replace(/^\/+/, "")}`;
}

/**
 * Hydrates perfume ids into storefront cards, in the order of `ids`. A perfume that is not
 * published any more, or lacks a slug, a primary image or an enabled-size price, is dropped rather
 * than half-shown (the caller decides whether to back-fill).
 */
export async function perfumeCards(db: Executor, ids: string[], mediaBaseUrl: string): Promise<PerfumeCard[]> {
  const rows = await repository.publishedPerfumesByIds(db, ids);
  const [images, prices] = await Promise.all([
    repository.cardImages(db, rows.map((row) => row.id)),
    repository.lowestEnabledPrices(db, rows.map((row) => row.id)),
  ]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const cards: PerfumeCard[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    const image = images.get(id);
    const price = prices.get(id);
    if (!row?.slug || !image?.objectKey || !image.width || !image.height || price === undefined) continue;
    cards.push({
      id: row.id,
      slug: row.slug,
      name: { fa: row.nameFa ?? row.nameEn ?? "", en: row.nameEn ?? row.nameFa ?? "" },
      image: {
        url: mediaUrl(mediaBaseUrl, image.objectKey),
        alt: { fa: image.altFa ?? "", en: image.altEn ?? "" },
        width: image.width,
        height: image.height,
      },
      fromPriceToman: price,
      unavailable: row.availability === "unavailable",
    });
  }
  return cards;
}
