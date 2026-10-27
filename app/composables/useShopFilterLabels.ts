import type { FilterOptions } from "~~/shared/schemas/filter-options";
import type { ShopState } from "~~/shared/schemas/shop-query";
import { formatToman } from "~~/shared/utils/mega-menu";
import type { ShopFilterGroup } from "~~/shared/utils/shop-filters";

// The active filters of the shop state as readable labels, in a fixed order: category, temperature,
// occasions, notes, brands, price, availability. Shared by the phone's removable chips and the page
// heading. Names of occasions, notes and brands come from the filter options; one that is not known
// yet (options still loading, or an id with no entity) yields no label.
export interface ShopFilterLabel {
  key: string;
  label: string;
  group?: ShopFilterGroup;
  value?: string;
  kind: "group" | "price" | "available";
}

export function useShopFilterLabels(state: MaybeRefOrGetter<ShopState>, options: MaybeRefOrGetter<FilterOptions | undefined>) {
  const { t, locale } = useI18n();
  return computed<ShopFilterLabel[]>(() => {
    const s = toValue(state);
    const opts = toValue(options);
    const lang = locale.value === "en" ? "en" : "fa";
    const nameOf = (name: { fa: string; en: string }) => name[lang] || name[lang === "en" ? "fa" : "en"];
    const toman = (amount: number) => formatToman(amount, lang);
    const out: ShopFilterLabel[] = [];
    for (const value of s.gender) out.push({ key: `gender:${value}`, label: t(`shop.catalog.filters.category.${value}`), group: "gender", value, kind: "group" });
    for (const value of s.temperature) out.push({ key: `temperature:${value}`, label: t(`shop.catalog.filters.temperature.${value}`), group: "temperature", value, kind: "group" });
    const named = (group: "occasion" | "note" | "brand", list: { id: string; name: { fa: string; en: string } }[] | undefined) => {
      for (const id of s[group]) {
        const entry = list?.find((candidate) => candidate.id === id);
        if (entry) out.push({ key: `${group}:${id}`, label: nameOf(entry.name), group, value: id, kind: "group" });
      }
    };
    named("occasion", opts?.occasions);
    named("note", opts?.notes);
    named("brand", opts?.brands);
    if (s.priceMin !== undefined || s.priceMax !== undefined) {
      const label =
        s.priceMin !== undefined && s.priceMax !== undefined
          ? t("shop.catalog.mobile.priceRange", { min: toman(s.priceMin), max: toman(s.priceMax) })
          : s.priceMin !== undefined
            ? t("shop.catalog.mobile.priceFrom", { min: toman(s.priceMin) })
            : t("shop.catalog.mobile.priceUpTo", { max: toman(s.priceMax!) });
      out.push({ key: "price", label, kind: "price" });
    }
    if (s.available) out.push({ key: "available", label: t("shop.catalog.filters.available.title"), kind: "available" });
    return out;
  });
}
