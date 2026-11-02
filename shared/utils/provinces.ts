import { PROVINCES, PROVINCE_KEYS, type Province, type ProvinceKey } from "../constants/provinces";
import { normalizeSearchText } from "./search-normalize";

export type ProvinceLocale = "fa" | "en";

const KEY_SET: ReadonlySet<string> = new Set(PROVINCE_KEYS);
export const isProvinceKey = (value: unknown): value is ProvinceKey => typeof value === "string" && KEY_SET.has(value);

const BY_KEY = new Map<string, Province>(PROVINCES.map((province) => [province.key, province]));

/** The province name in the viewer's language; an unknown value (never stored) is shown as it is. */
export function provinceName(key: string, locale: ProvinceLocale): string {
  const province = BY_KEY.get(key);
  return province ? province[locale] : key;
}

/** The packing slip prints the province in Persian whatever the admin's language is (parcels travel inside Iran). */
export const provincePrintName = (key: string): string => provinceName(key, "fa");

/** Spaces and half-spaces are ignored on top of the shared search normalization (ي/ی, ك/ک, diacritics, case). */
const matchText = (value: string) => normalizeSearchText(value).replace(/[\s‌]/g, "");

const NAME_INDEX = new Map<string, ProvinceKey>();
for (const province of PROVINCES) {
  NAME_INDEX.set(matchText(province.fa), province.key);
  NAME_INDEX.set(matchText(province.en), province.key);
  NAME_INDEX.set(matchText(province.key), province.key);
}

/** The key a free-text province name stands for (either language), or `null`. The migration applies the same rule. */
export function provinceKeyFromName(name: string): ProvinceKey | null {
  return NAME_INDEX.get(matchText(name)) ?? null;
}

/** All provinces alphabetically in the viewer's language. */
export function sortedProvinces(locale: ProvinceLocale): Province[] {
  const collator = new Intl.Collator(locale === "fa" ? "fa" : "en");
  return [...PROVINCES].sort((a, b) => collator.compare(a[locale], b[locale]));
}

/** Provinces whose Persian or English name contains the query (ignoring ي/ی, ك/ک, ZWNJ, spaces and case), sorted for the viewer. */
export function filterProvinces(query: string, locale: ProvinceLocale): Province[] {
  const needle = matchText(query);
  const all = sortedProvinces(locale);
  if (needle === "") return all;
  return all.filter((province) => matchText(province.fa).includes(needle) || matchText(province.en).includes(needle));
}
