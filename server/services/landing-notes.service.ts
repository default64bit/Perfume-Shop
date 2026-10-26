import type { Db } from "../database/types";
import type { LandingSectionData } from "../../shared/schemas/landing";
import { topNotes } from "./catalog-notes";

/**
 * Landing Notes section: the same selection the Shop mega menu uses, once per locale because the
 * order depends on the localized name and the feed serves both locales from one cache entry.
 */
export async function buildNotesSection({ db, mediaBaseUrl }: { db: Db; mediaBaseUrl: string }): Promise<LandingSectionData["notes"]> {
  const [fa, en] = await Promise.all([topNotes(db, mediaBaseUrl, "fa"), topNotes(db, mediaBaseUrl, "en")]);
  return { fa, en };
}
