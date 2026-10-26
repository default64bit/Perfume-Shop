import type { Executor } from "../database/types";
import { MENU_LIMITS, type MenuEntry, type MenuImage } from "../../shared/schemas/catalog-menu";
import * as repository from "../repositories/catalog-menu.repository";
import { mediaUrl } from "./perfume-cards";

type Locale = "fa" | "en";
type Localized = { nameFa: string | null; nameEn: string };

/** A brand or note without a Persian alias shows its English name in Persian too. */
export const faName = (row: Localized) => row.nameFa?.trim() || row.nameEn;

export function imageOf(
  row: { objectKey: string | null; width: number | null; height: number | null },
  alt: { fa: string | null; en: string | null },
  mediaBaseUrl: string,
): MenuImage | undefined {
  if (!row.objectKey || !row.width || !row.height) return undefined;
  return {
    url: mediaUrl(mediaBaseUrl, row.objectKey),
    alt: { fa: alt.fa ?? "", en: alt.en ?? "" },
    width: row.width,
    height: row.height,
  };
}

/** Published-perfume count descending, then localized name ascending, then id; capped at `limit`. */
export function ordered<T extends Localized & { id: string; publishedCount: number }>(rows: T[], locale: Locale, limit: number): T[] {
  const collator = new Intl.Collator(locale === "fa" ? "fa" : "en");
  const nameOf = (row: T) => (locale === "fa" ? faName(row) : row.nameEn);
  return [...rows]
    .sort(
      (a, b) =>
        b.publishedCount - a.publishedCount || collator.compare(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, limit);
}

export function taxonomyEntry(
  row: Localized & { id: string; objectKey: string | null; width: number | null; height: number | null; altFa: string | null; altEn: string | null },
  mediaBaseUrl: string,
): MenuEntry {
  const image = imageOf(row, { fa: row.altFa, en: row.altEn }, mediaBaseUrl);
  return { id: row.id, name: { fa: faName(row), en: row.nameEn }, ...(image ? { image } : {}) };
}

/**
 * The scent notes shopper-facing surfaces show (Shop mega menu and the landing Notes section):
 * notes referenced by at least one published perfume (published unavailable counts), ordered by
 * published-perfume count, then localized name, then id, capped at ten.
 */
export async function topNotes(db: Executor, mediaBaseUrl: string, locale: Locale): Promise<MenuEntry[]> {
  const rows = await repository.notesWithPublishedPerfumes(db);
  return ordered(rows, locale, MENU_LIMITS.notes).map((row) => taxonomyEntry(row, mediaBaseUrl));
}
