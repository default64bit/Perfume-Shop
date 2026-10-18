import { localizedPath, type PathLocale } from "./locale-path";

/**
 * Typed catalog link builders (catalog-browsing owns the names): brand and note filters carry the
 * entity id, the perfume page carries its current slug. Callers never hand-write these strings.
 */
export function catalogLinks(locale: PathLocale) {
  const shop = () => localizedPath("/shop", locale);
  return {
    shop,
    brand: (id: string) => `${shop()}?brand=${encodeURIComponent(id)}`,
    note: (id: string) => `${shop()}?note=${encodeURIComponent(id)}`,
    perfume: (slug: string) => localizedPath(`/perfume/${encodeURIComponent(slug)}`, locale),
  };
}
