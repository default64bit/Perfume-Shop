import type { Db } from "../database/types";
import { perfumeDetailSchema, type PerfumeDetail } from "../../shared/schemas/perfume-detail";
import * as listRepository from "../repositories/catalog-list.repository";
import * as repository from "../repositories/catalog-detail.repository";
import { DomainError } from "../utils/domain-errors";
import { faName, imageOf, ordered } from "./catalog-notes";
import { priceOf, winningPromotionForPerfume } from "./promotion-pricing";

export interface GetPerfumeDetailDeps {
  db: Db;
  mediaBaseUrl: string;
  slug: string;
  /** When the Promotion window is evaluated. Defaults to the current time. The pricing module does not read the clock. */
  now?: Date;
}

/** A draft, archived, unknown or malformed slug: one answer, so nothing reveals that a perfume exists. */
export const perfumeNotFound = () => new DomainError(404, "Not Found", "not_found");

/**
 * One published perfume by its current or a historical slug (shop-page spec "Perfume detail API").
 * The payload is locale-neutral. Because one list serves both locales, notes and occasions are
 * ordered by English name after the specified primary key (note count for notes), then id.
 */
export async function getPerfumeDetail(deps: GetPerfumeDetailDeps): Promise<PerfumeDetail> {
  const { db, mediaBaseUrl } = deps;
  const row = await repository.findPublishedBySlug(db, deps.slug);
  if (!row || !row.slug || !row.gender || !row.temperature) throw perfumeNotFound();

  const at = deps.now ?? new Date();
  const [images, sizes, occasionRows, detailRows, noteRows, rating, winner] = await Promise.all([
    repository.imagesOf(db, row.id),
    repository.enabledSizesOf(db, row.id),
    repository.occasionsOf(db, row.id),
    repository.detailRowsOf(db, row.id),
    listRepository.notesOfPerfumes(db, [row.id]),
    repository.ratingOf(db, row.id),
    winningPromotionForPerfume(db, row.id, at),
  ]);

  const notes = ordered(noteRows.map((note) => ({ ...note, id: note.noteId })), "en", Infinity);
  const sortedOccasions = ordered(occasionRows.map((occasion) => ({ ...occasion, publishedCount: 0 })), "en", Infinity);

  return perfumeDetailSchema.parse({
    id: row.id,
    slug: row.slug,
    name: { fa: row.nameFa ?? row.nameEn ?? "", en: row.nameEn ?? row.nameFa ?? "" },
    description: { fa: row.descriptionFa ?? row.descriptionEn ?? "", en: row.descriptionEn ?? row.descriptionFa ?? "" },
    brand: { fa: faName({ nameFa: row.brandNameFa, nameEn: row.brandNameEn }), en: row.brandNameEn },
    gender: row.gender,
    temperature: row.temperature,
    notes: notes.map((note) => ({ id: note.id, name: { fa: faName(note), en: note.nameEn } })),
    occasions: sortedOccasions.map((occasion) => ({ id: occasion.id, name: { fa: occasion.nameFa, en: occasion.nameEn } })),
    detailRows: detailRows.map((r) => ({ label: { fa: r.labelFa, en: r.labelEn }, value: { fa: r.valueFa, en: r.valueEn } })),
    images: images.flatMap((image) => imageOf(image, { fa: image.altFa, en: image.altEn }, mediaBaseUrl) ?? []),
    sizes: sizes.map((size) => {
      const priced = priceOf(size.priceToman, winner);
      return { ml: size.ml, priceToman: priced.unitToman, listPriceToman: priced.listToman };
    }),
    promotion: winner,
    unavailable: row.availability === "unavailable",
    rating,
  });
}
