import { eq, inArray } from "drizzle-orm";
import type { Executor } from "../database/types";
import { brands, occasions, perfumeOccasions, perfumeScentNotes, perfumes, scentNotes } from "../database/schema";
import { normalizeSearchText } from "../../shared/utils/search-normalize";

/**
 * Rebuilds `perfumes.search_text` for the given perfumes: its own names plus its brand's, notes' and
 * occasions' names, normalized with the shared normalizer (data-model Search). Call it in the same
 * transaction as any change to a name a perfume's search text includes.
 */
export async function rebuildPerfumeSearchText(db: Executor, perfumeIds: string[]): Promise<void> {
  if (perfumeIds.length === 0) return;
  const rows = await db
    .select({ id: perfumes.id, nameFa: perfumes.nameFa, nameEn: perfumes.nameEn, brandEn: brands.nameEn, brandFa: brands.nameFa })
    .from(perfumes)
    .leftJoin(brands, eq(perfumes.brandId, brands.id))
    .where(inArray(perfumes.id, perfumeIds));
  const notes = await db
    .select({ perfumeId: perfumeScentNotes.perfumeId, nameFa: scentNotes.nameFa, nameEn: scentNotes.nameEn })
    .from(perfumeScentNotes)
    .innerJoin(scentNotes, eq(perfumeScentNotes.scentNoteId, scentNotes.id))
    .where(inArray(perfumeScentNotes.perfumeId, perfumeIds));
  const occasionRows = await db
    .select({ perfumeId: perfumeOccasions.perfumeId, nameFa: occasions.nameFa, nameEn: occasions.nameEn })
    .from(perfumeOccasions)
    .innerJoin(occasions, eq(perfumeOccasions.occasionId, occasions.id))
    .where(inArray(perfumeOccasions.perfumeId, perfumeIds));

  const labels = (list: { perfumeId: string; nameFa: string; nameEn: string }[], id: string) =>
    list.filter((row) => row.perfumeId === id).flatMap((row) => [row.nameFa, row.nameEn]);
  for (const row of rows) {
    const text = [row.nameFa, row.nameEn, row.brandEn, row.brandFa, ...labels(notes, row.id), ...labels(occasionRows, row.id)]
      .filter((part): part is string => Boolean(part))
      .join(" ");
    await db.update(perfumes).set({ searchText: normalizeSearchText(text) }).where(eq(perfumes.id, row.id));
  }
}

export async function perfumeIdsOfBrand(db: Executor, brandId: string): Promise<string[]> {
  return (await db.select({ id: perfumes.id }).from(perfumes).where(eq(perfumes.brandId, brandId))).map((row) => row.id);
}
