import { IMPORT_EXAMPLE_KEY, IMPORT_FORMAT, IMPORT_VERSION } from "../../constants/catalog-import";

/** A plausible whole-Toman price for a bottle size, so every enabled size has one in the example. */
const priceFor = (ml: number, factor: number) => Math.max(1, Math.round((ml * factor) / 1000)) * 1000;

/**
 * The filled example catalog (spec "Template"): bilingual sample text, image paths that do not exist, and prices keyed
 * by the bottle sizes enabled at download time. It holds no real shop data. The first key is the reserved `_example`
 * line the importer refuses until it is deleted.
 */
export function buildCatalogTemplate(enabledSizesMl: readonly number[]) {
  const prices = (factor: number, only?: number) => Object.fromEntries(enabledSizesMl.slice(0, only ?? enabledSizesMl.length).map((ml) => [String(ml), priceFor(ml, factor)]));
  const detailRows = [{ labelEn: "Longevity", labelFa: "ماندگاری", valueEn: "8 hours", valueFa: "۸ ساعت" }];
  const common = { gender: "both", temperature: "warm", detailRows };
  return {
    [IMPORT_EXAMPLE_KEY]: "This is an example. Delete this line and replace the sample records with your own. / این یک نمونه است. این خط را پاک کنید و رکوردهای نمونه را با رکوردهای خودتان جایگزین کنید.",
    format: IMPORT_FORMAT,
    version: IMPORT_VERSION,
    brands: [
      { nameEn: "Maison Aurel", nameFa: "مزون اورل", image: { file: "brands/maison-aurel.jpg", altEn: "Maison Aurel logo", altFa: "لوگوی مزون اورل" } },
      { nameEn: "Noor Atelier", nameFa: "نور آتلیه" },
    ],
    scentNotes: [
      { nameEn: "Oud", nameFa: "عود" },
      { nameEn: "Bergamot", nameFa: "برگاموت" },
    ],
    occasions: [
      { nameEn: "Evening", nameFa: "شب" },
      { nameEn: "Daily", nameFa: "روزمره" },
    ],
    perfumes: [
      {
        slug: "oud-nuit", nameEn: "Oud Nuit", nameFa: "عود نویت", descriptionEn: "A deep, smoky oud softened by bergamot.", descriptionFa: "عودی عمیق و دودی که با برگاموت لطیف می‌شود.",
        brand: "Maison Aurel", notes: ["Oud", "Bergamot"], occasions: ["Evening"], ...common, prices: prices(65),
        images: [{ file: "oud-nuit-front.jpg", altEn: "Oud Nuit bottle, front", altFa: "بطری عود نویت، از روبه‌رو", primary: true }],
      },
      {
        nameEn: "Rose Layl", nameFa: "رز لیل", descriptionEn: "Rose and evening air. The slug is made from the English name.", descriptionFa: "گل رز و هوای شامگاه. شناسه از نام انگلیسی ساخته می‌شود.",
        brand: "Noor Atelier", notes: ["Bergamot"], occasions: ["Evening", "Daily"], ...common, prices: prices(55),
        images: [{ file: "rose-layl-front.jpg", altEn: "Rose Layl bottle", altFa: "بطری رز لیل" }],
      },
      {
        slug: "citrus-sahar", nameEn: "Citrus Sahar", nameFa: "سیترس سحر", descriptionEn: "A draft: it has no prices for some sizes and one image lacks its Persian alt text.", descriptionFa: "پیش‌نویس: برای بعضی اندازه‌ها قیمت ندارد و یک تصویر متن جایگزین فارسی ندارد.",
        brand: "Noor Atelier", notes: ["Bergamot"], occasions: ["Daily"], ...common, prices: prices(45, 1),
        images: [{ file: "citrus-sahar-front.jpg", altEn: "Citrus Sahar bottle" }],
      },
      {
        slug: "amber-zar", nameEn: "Amber Zar", nameFa: "عنبر زر", descriptionEn: "Its brand is only mentioned by name, so it is created with this perfume.", descriptionFa: "برند آن فقط با نام آمده است، پس همراه این عطر ساخته می‌شود.",
        brand: "Atelier Zar", notes: ["Oud"], occasions: ["Evening"], ...common, prices: prices(75),
        images: [{ file: "amber-zar-front.jpg", altEn: "Amber Zar bottle", altFa: "بطری عنبر زر" }],
      },
    ],
  };
}
