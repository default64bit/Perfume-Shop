import type { PopularFilter } from "~~/shared/schemas/popular";
import { catalogLinks } from "~~/shared/utils/catalog-routes";
import { localizedPath } from "~~/shared/utils/locale-path";

/**
 * Typed route helpers for the shell. Route paths and query names are owned by the catalog and
 * account specs; the shell only links to these reserved paths and never hard-codes a locale prefix.
 * Pages that do not exist yet simply answer with the normal 404.
 */
export function useShopRoutes() {
  const { locale } = useI18n();
  const localePath = (path: string) => localizedPath(path, locale.value === "en" ? "en" : "fa");
  const catalog = catalogLinks(locale.value === "en" ? "en" : "fa");
  return {
    shopBrand: catalog.brand,
    shopNote: catalog.note,
    shopSearch: catalog.search,
    /** The catalog for a full URL state (filters, price, size, `available`, sort, search). */
    shopState: catalog.shopState,
    perfume: catalog.perfume,
    home: () => localePath("/"),
    shop: () => localePath("/shop"),
    /** Catalog URLs use the parameter names owned by catalog-browsing (locale-neutral). */
    shopGender: (gender: "women" | "men") => `${localePath("/shop")}?gender=${gender}`,
    /** The Popular sort, optionally narrowed by a landing tab's single filter. */
    shopPopular: (filter?: PopularFilter) => catalog.popular(filter),
    about: () => localePath("/about"),
    blog: () => localePath("/blog"),
    blogCategory: (slug: string) => localePath(`/blog/category/${encodeURIComponent(slug)}`),
    blogArticle: (slug: string) => localePath(`/blog/${encodeURIComponent(slug)}`),
    /** The Contact page; an order number (digits only) makes it pre-fill an editable line about that order. */
    contact: (orderNumber?: number | string) => (orderNumber === undefined ? localePath("/contact") : `${localePath("/contact")}?order=${encodeURIComponent(String(orderNumber))}`),
    /** The FAQ is a landing-page anchor; there is no `/faq` route. */
    faq: () => {
      const home = localePath("/");
      return `${home.endsWith("/") ? home : `${home}/`}#faq`;
    },
    cart: () => localePath("/cart"),
    checkout: () => localePath("/checkout"),
    checkoutResult: (orderId: string) => localePath(`/checkout/result/${orderId}`),
    order: (orderId: string) => localePath(`/profile/orders/${orderId}`),
    profile: () => localePath("/profile"),
    addresses: () => localePath("/profile/addresses"),
    orders: () => localePath("/profile/orders"),
    wallet: () => localePath("/profile/wallet"),
    favorites: () => localePath("/profile/favorites"),
    admin: () => localePath("/admin"),
  };
}
