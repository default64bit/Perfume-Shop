import { describe, expect, it } from "vitest";
import type { PerfumeDetail } from "../../../shared/schemas/perfume-detail";
import { buildPerfumeJsonLd, perfumeAlternates } from "../../../shared/utils/perfume-jsonld";

const detail = (over: Partial<PerfumeDetail> = {}): PerfumeDetail => ({
  id: "1",
  slug: "royal",
  name: { fa: "رویال", en: "Royal" },
  description: { fa: "توضیح", en: "About" },
  brand: { fa: "شانل", en: "Chanel" },
  gender: "both",
  temperature: "warm",
  notes: [],
  occasions: [],
  detailRows: [],
  images: [{ url: "https://m/a.webp", alt: { fa: "a", en: "a" }, width: 1, height: 1 }],
  sizes: [{ ml: 10, priceToman: 100_000, listPriceToman: 100_000 }, { ml: 50, priceToman: 450_000, listPriceToman: 450_000 }],
  promotion: null,
  unavailable: false,
  rating: { average: null, count: 0 },
  ...over,
});
const URL_ = "https://shop.test/perfume/royal";

describe("buildPerfumeJsonLd", () => {
  it("emits an AggregateOffer in rial (Toman x 10) with the lowest and highest enabled prices", () => {
    const ld = buildPerfumeJsonLd(detail(), "en", URL_) as { offers: Record<string, unknown> };
    expect(ld.offers).toMatchObject({ "@type": "AggregateOffer", priceCurrency: "IRR", lowPrice: 1_000_000, highPrice: 4_500_000, availability: "https://schema.org/InStock" });
  });

  it("marks an unavailable perfume OutOfStock and keeps the offer", () => {
    const ld = buildPerfumeJsonLd(detail({ unavailable: true }), "en", URL_) as { offers: Record<string, unknown> };
    expect(ld.offers).toMatchObject({ availability: "https://schema.org/OutOfStock", lowPrice: 1_000_000 });
  });

  it("emits aggregateRating only with a verified review, at full precision", () => {
    expect(buildPerfumeJsonLd(detail(), "en", URL_)).not.toHaveProperty("aggregateRating");
    const ld = buildPerfumeJsonLd(detail({ rating: { average: 13 / 3, count: 3 } }), "en", URL_) as { aggregateRating: Record<string, unknown> };
    expect(ld.aggregateRating).toMatchObject({ ratingValue: 13 / 3, ratingCount: 3 });
  });

  it("uses the promoted low and high prices and adds no sale end or percentage", () => {
    const ld = buildPerfumeJsonLd(
      detail({
        name: { fa: "رویال", en: "Royal" },
        description: { fa: "توضیح", en: "About" },
        sizes: [
          { ml: 10, priceToman: 70_000, listPriceToman: 100_000 },
          { ml: 30, priceToman: 140_000, listPriceToman: 200_000 },
        ],
        promotion: { id: "p", percentage: 30 },
      }),
      "en",
      URL_,
    ) as { name: string; description: string; offers: Record<string, unknown> };
    expect(ld.offers).toMatchObject({ lowPrice: 700_000, highPrice: 1_400_000 });
    expect(JSON.stringify(ld)).not.toContain("priceValidUntil");
    expect(JSON.stringify(ld)).not.toContain("SalePrice");
    expect(ld.name).toBe("Royal");
    expect(ld.description).toBe("About");
    expect(JSON.stringify(ld)).not.toContain("%");
  });

  it("follows the active locale", () => {
    expect(buildPerfumeJsonLd(detail(), "fa", URL_)).toMatchObject({ name: "رویال", brand: { name: "شانل" }, description: "توضیح" });
    expect(buildPerfumeJsonLd(detail(), "en", URL_)).toMatchObject({ name: "Royal", brand: { name: "Chanel" } });
  });
});

describe("perfumeAlternates", () => {
  it("returns the fa/en pair and x-default for the current slug", () => {
    expect(perfumeAlternates("royal-oud", "https://shop.test/")).toEqual([
      { hreflang: "fa-IR", href: "https://shop.test/perfume/royal-oud" },
      { hreflang: "en", href: "https://shop.test/en/perfume/royal-oud" },
      { hreflang: "x-default", href: "https://shop.test/perfume/royal-oud" },
    ]);
  });
});
