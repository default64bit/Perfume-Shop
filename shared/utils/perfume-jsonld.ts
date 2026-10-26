import type { PerfumeDetail } from "../schemas/perfume-detail";

type Lang = "fa" | "en";

const pick = (value: { fa: string; en: string }, lang: Lang) => (lang === "en" ? value.en || value.fa : value.fa || value.en);

/** schema.org needs an ISO 4217 currency, so Toman becomes rial (x 10) here and nowhere else. */
export const tomanToRial = (toman: number) => toman * 10;

/**
 * The `Product` structured data of the dedicated perfume page (seo-and-performance "Perfume structured
 * data details"): an `AggregateOffer` over the enabled sizes' lowest and highest prices in IRR,
 * `InStock`/`OutOfStock` from the availability flag (markup only), and an `aggregateRating` only when
 * at least one verified review exists. Name, brand, description and image follow the active locale.
 * `origin` is the site origin; `url` is the page's canonical URL.
 */
export function buildPerfumeJsonLd(detail: PerfumeDetail, lang: Lang, url: string): Record<string, unknown> {
  const prices = detail.sizes.map((size) => size.priceToman);
  const image = detail.images[0];
  const availability = detail.unavailable ? "https://schema.org/OutOfStock" : "https://schema.org/InStock";
  const offers =
    prices.length > 0
      ? {
          "@type": "AggregateOffer",
          priceCurrency: "IRR",
          lowPrice: tomanToRial(Math.min(...prices)),
          highPrice: tomanToRial(Math.max(...prices)),
          offerCount: prices.length,
          availability,
          url,
        }
      : undefined;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: pick(detail.name, lang),
    description: pick(detail.description, lang),
    brand: { "@type": "Brand", name: pick(detail.brand, lang) },
    url,
    ...(image ? { image: image.url } : {}),
    ...(offers ? { offers } : {}),
    ...(detail.rating.count > 0 && detail.rating.average !== null
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: detail.rating.average, ratingCount: detail.rating.count, bestRating: 5, worstRating: 1 } }
      : {}),
  };
}

/**
 * The reciprocal `hreflang` pair for a perfume page plus `x-default` (the Persian page), always with
 * the current slug (seo-and-performance; catalog-browsing "Perfume route"). `origin` is the site origin.
 */
export function perfumeAlternates(slug: string, origin: string): { hreflang: string; href: string }[] {
  const base = origin.replace(/\/+$/, "");
  const path = `/perfume/${encodeURIComponent(slug)}`;
  const fa = `${base}${path}`;
  return [
    { hreflang: "fa-IR", href: fa },
    { hreflang: "en", href: `${base}/en${path}` },
    { hreflang: "x-default", href: fa },
  ];
}
