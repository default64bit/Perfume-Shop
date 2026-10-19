import type { Db } from "../database/types";
import { SUGGESTION_LIMITS, type SearchSuggestions } from "../../shared/schemas/search-suggestions";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/search.repository";
import { faName, taxonomyEntry } from "./catalog-notes";
import { perfumeCards } from "./perfume-cards";

// Category names (landing search matches them like labels). A query matches a category when it is a
// prefix of one of its Persian or English names, so "men" never matches "women".
const CATEGORY_NAMES = [
  { names: ["women", "زنانه"], genders: ["women", "both"] as const, temperatures: [] as const },
  { names: ["men", "مردانه"], genders: ["men", "both"] as const, temperatures: [] as const },
  { names: ["cold", "سرد"], genders: [] as const, temperatures: ["cold"] as const },
  { names: ["warm", "گرم"], genders: [] as const, temperatures: ["warm"] as const },
];

function categoryMatch(query: string): repository.CategoryMatch {
  const genders = new Set<"women" | "men" | "both">();
  const temperatures = new Set<"cold" | "warm">();
  for (const category of CATEGORY_NAMES) {
    if (!category.names.some((name) => normalizeSearchText(name).startsWith(query))) continue;
    category.genders.forEach((g) => genders.add(g));
    category.temperatures.forEach((t) => temperatures.add(t));
  }
  return { genders: [...genders], temperatures: [...temperatures] };
}

// A bounded window of the newest matches is re-ranked so name-prefix matches come first.
const CANDIDATE_WINDOW = 40;
const EMPTY: SearchSuggestions = { perfumes: [], brands: [], notes: [] };

const startsWithQuery = (query: string, ...names: (string | null | undefined)[]) =>
  names.some((name) => name && normalizeSearchText(name).startsWith(query));

export interface SearchSuggestionsDeps {
  db: Db;
  /** The shopper's raw text (normalized here with the same function that fills `search_text`). */
  q: string;
  mediaBaseUrl: string;
}

/**
 * Landing search suggestions (catalog-browsing spec): up to five published perfumes plus up to three
 * brand/note entries, matched on normalized Persian/English text. Drafts and archived perfumes never
 * appear; a perfume that cannot be shown as a complete card is skipped.
 */
export async function buildSearchSuggestions({ db, q, mediaBaseUrl }: SearchSuggestionsDeps): Promise<SearchSuggestions> {
  const query = normalizeSearchText(q);
  if (query.length < SUGGESTION_LIMITS.minQueryLength) return EMPTY;
  const pattern = repository.containsPattern(query);

  const [candidates, brandRows, noteRows] = await Promise.all([
    repository.matchingPerfumes(db, pattern, categoryMatch(query), CANDIDATE_WINDOW),
    repository.matchingBrands(db, pattern, SUGGESTION_LIMITS.entries * 2),
    repository.matchingNotes(db, pattern, SUGGESTION_LIMITS.entries * 2),
  ]);

  const ranked = [
    ...candidates.filter((c) => startsWithQuery(query, c.nameFa, c.nameEn)),
    ...candidates.filter((c) => !startsWithQuery(query, c.nameFa, c.nameEn)),
  ];
  const cards = (await perfumeCards(db, ranked.map((c) => c.id), mediaBaseUrl)).slice(0, SUGGESTION_LIMITS.perfumes);
  const brandNames = await repository.brandNamesByPerfumeId(db, cards.map((card) => card.id));
  const perfumes = cards.map((card) => {
    const brand = brandNames.get(card.id);
    return brand ? { ...card, brand: { fa: faName(brand), en: brand.nameEn } } : card;
  });

  // Brands and notes compete for three slots: name-prefix first, then more published perfumes.
  const entries = [
    ...brandRows.map((row) => ({ kind: "brand" as const, row })),
    ...noteRows.map((row) => ({ kind: "note" as const, row })),
  ]
    .sort(
      (a, b) =>
        Number(startsWithQuery(query, b.row.nameFa, b.row.nameEn)) - Number(startsWithQuery(query, a.row.nameFa, a.row.nameEn)) ||
        b.row.publishedCount - a.row.publishedCount ||
        a.row.nameEn.localeCompare(b.row.nameEn),
    )
    .slice(0, SUGGESTION_LIMITS.entries);

  return {
    perfumes,
    brands: entries.filter((e) => e.kind === "brand").map((e) => taxonomyEntry(e.row, mediaBaseUrl)),
    notes: entries.filter((e) => e.kind === "note").map((e) => taxonomyEntry(e.row, mediaBaseUrl)),
  };
}
