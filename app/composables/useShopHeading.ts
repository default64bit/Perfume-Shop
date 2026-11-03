import type { FilterOptions } from "~~/shared/schemas/filter-options";
import type { ShopState } from "~~/shared/schemas/shop-query";
import { formatToman } from "~~/shared/utils/mega-menu";

// The shop page's heading: "All perfumes" with no filter, otherwise one natural sentence built from
// the active filters, e.g. "Cold perfumes for men ideal for evening with lemon notes priced up to
// 400,000 Toman". Each clause is a locale message (word order differs between English and Persian);
// named filters whose names are not loaded yet are left out until they arrive. Sort and search are
// not filters and do not change the heading.
export function useShopHeading(state: MaybeRefOrGetter<ShopState>, options: MaybeRefOrGetter<FilterOptions | undefined>) {
  const { t, locale } = useI18n();
  return computed(() => {
    const s = toValue(state);
    const opts = toValue(options);
    const lang = locale.value === "en" ? "en" : "fa";
    const list = (items: string[]) => new Intl.ListFormat(lang, { style: "long", type: "conjunction" }).format(items);
    const names = (ids: string[], source: { id: string; name: { fa: string; en: string } }[] | undefined) =>
      ids.flatMap((id) => {
        const entry = source?.find((candidate) => candidate.id === id);
        return entry ? [entry.name[lang] || entry.name[lang === "en" ? "fa" : "en"]] : [];
      });

    const hasFilter =
      s.gender.length + s.temperature.length + s.occasion.length + s.note.length + s.brand.length > 0 || s.priceMin !== undefined || s.priceMax !== undefined || s.available;
    if (!hasFilter) return t("shop.catalog.page.heading");

    const genders = s.gender.filter((value) => value !== "unisex").map((value) => t(`shop.catalog.page.sentence.genderList.${value}`));
    const parts = [
      t("shop.catalog.page.sentence.lead", {
        temperature: list(s.temperature.map((value) => t(`shop.catalog.page.sentence.temperature.${value}`))),
        unisex: s.gender.includes("unisex") ? t("shop.catalog.page.sentence.unisex") : "",
        gender: genders.length > 0 ? t("shop.catalog.page.sentence.forGender", { list: list(genders) }) : "",
      }),
    ];
    // Only the bare lead noun means every active filter is an id that matches no known entity (the shop
    // ignores those, catalog-browsing) or whose name has not loaded yet: that is still "all perfumes".
    const leadHasSlots = s.temperature.length > 0 || s.gender.length > 0;
    const clause = (key: string, values: string[]) => {
      if (values.length > 0) parts.push(t(`shop.catalog.page.sentence.${key}`, { list: list(values) }));
    };
    clause("occasion", names(s.occasion, opts?.occasions));
    clause("note", names(s.note, opts?.notes));
    clause("brand", names(s.brand, opts?.brands));
    const toman = (amount: number) => formatToman(amount, lang);
    if (s.priceMin !== undefined && s.priceMax !== undefined) parts.push(t("shop.catalog.page.sentence.priceRange", { min: toman(s.priceMin), max: toman(s.priceMax) }));
    else if (s.priceMin !== undefined) parts.push(t("shop.catalog.page.sentence.priceFrom", { min: toman(s.priceMin) }));
    else if (s.priceMax !== undefined) parts.push(t("shop.catalog.page.sentence.priceUpTo", { max: toman(s.priceMax) }));
    if (s.available) parts.push(t("shop.catalog.page.sentence.available"));

    if (parts.length === 1 && !leadHasSlots) return t("shop.catalog.page.heading");

    const sentence = parts.join(" ").replace(/\s+/g, " ").trim();
    return sentence.charAt(0).toLocaleUpperCase(lang) + sentence.slice(1);
  });
}
