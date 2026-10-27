// Throwaway copy and sample rows for the Offers prototype. Not a schema.

export type Localized = { fa: string; en: string };
export type Tint = "rose" | "sage" | "lavender" | "inverse";

export type Offer = {
  id: string;
  pct: number;
  title: Localized;
  subtitle: Localized | null;
  tint: Tint;
  /** Stand-in photograph. False renders the token-coloured fallback. */
  image: boolean;
};

export const OFFERS: Offer[] = [
  {
    id: "cool",
    pct: 40,
    title: { fa: "عطرهای خنک، تا ۴۰٪", en: "Cool scents, up to 40%" },
    subtitle: { fa: "تا آخر هفته", en: "Through the weekend" },
    tint: "sage",
    image: true,
  },
  {
    id: "niche",
    pct: 30,
    title: { fa: "خانه‌های نیش", en: "Niche houses" },
    subtitle: { fa: "همهٔ حجم‌ها", en: "Every size" },
    tint: "rose",
    image: true,
  },
  {
    id: "floral",
    pct: 25,
    title: { fa: "رایحه‌های گلی", en: "Floral notes" },
    subtitle: null,
    tint: "lavender",
    image: false,
  },
  {
    id: "women",
    pct: 20,
    title: { fa: "منتخب زنانه", en: "The women's edit" },
    subtitle: { fa: "پنج عطر", en: "Five perfumes" },
    tint: "inverse",
    image: false,
  },
  {
    id: "warm",
    pct: 15,
    title: { fa: "شروع‌های گرم", en: "Warm openings" },
    subtitle: { fa: "برای پاییز", en: "For autumn" },
    tint: "rose",
    image: true,
  },
];

/** Whole Toman: list minus floor(list × percent / 100). */
export function promotedPrice(list: number, pct: number): number {
  return list - Math.floor((list * pct) / 100);
}

export const SPECIMENS = {
  shop: {
    name: { fa: "بلو بلوم", en: "Bleu Bloom" } satisfies Localized,
    brand: { fa: "آتلیه نو", en: "Atelier No." } satisfies Localized,
    sizeMl: 50,
    list: 1_850_000,
    pct: 25,
  },
  from: {
    name: { fa: "نیش وود", en: "Niche Wood" } satisfies Localized,
    brand: { fa: "خانهٔ عود", en: "Oud House" } satisfies Localized,
    sizeMl: 30,
    list: 980_000,
    pct: 20,
  },
  unavailable: {
    name: { fa: "مه شب", en: "Night Haze" } satisfies Localized,
    brand: { fa: "آتلیه نو", en: "Atelier No." } satisfies Localized,
  },
  cart: {
    name: { fa: "بلو بلوم", en: "Bleu Bloom" } satisfies Localized,
    sizeMl: 50,
    qty: 2,
    list: 1_200_000,
    pct: 15,
  },
  checkout: {
    name: { fa: "رایحهٔ گلی", en: "Soft Floral" } satisfies Localized,
    sizeMl: 30,
    qty: 1,
    list: 890_000,
    pct: 30,
  },
  order: {
    name: { fa: "شروع گرم", en: "Warm Opening" } satisfies Localized,
    sizeMl: 100,
    qty: 1,
    list: 2_400_000,
    pct: 20,
  },
} as const;

export function offerLabels(lang: "fa" | "en") {
  if (lang === "en") {
    return {
      offers: "Offers",
      pause: "Pause offers",
      play: "Play offers",
      pauseCards: "Pause offer cards",
      playCards: "Play offer cards",
      prev: "Previous offers",
      next: "Next offers",
      marquee: "Offer titles",
      shopOffer: "Shop this offer",
      unavailable: "Unavailable",
      ml: (ml: string) => `${ml} ml`,
      qty: (n: string) => `Qty ${n}`,
      money: (amount: string) => `${amount} Toman`,
      fromPrice: (amount: string) => `From ${amount} Toman`,
      contexts: "Prototype only — these price rows are not a landing section.",
      shop: "Shop card",
      fromCard: "From card",
      unavailableCard: "Unavailable",
      cart: "Cart line",
      checkout: "Checkout line",
      order: "Order line",
      subtotal: "Line total",
    };
  }
  return {
    offers: "پیشنهادها",
    pause: "توقف پیشنهادها",
    play: "پخش پیشنهادها",
    pauseCards: "توقف کارت‌های پیشنهاد",
    playCards: "پخش کارت‌های پیشنهاد",
    prev: "پیشنهاد قبلی",
    next: "پیشنهاد بعدی",
    marquee: "عنوان پیشنهادها",
    shopOffer: "دیدن این پیشنهاد",
    unavailable: "ناموجود",
    ml: (ml: string) => `${ml} میلی‌لیتر`,
    qty: (n: string) => `${n} عدد`,
    money: (amount: string) => `${amount} تومان`,
    fromPrice: (amount: string) => `از ${amount} تومان`,
    contexts: "فقط نمونه — این ردیف‌های قیمت بخش صفحهٔ فرود نیستند.",
    shop: "کارت فروشگاه",
    fromCard: "کارت «از»",
    unavailableCard: "ناموجود",
    cart: "خط سبد",
    checkout: "خط تسویه",
    order: "خط سفارش",
    subtotal: "جمع خط",
  };
}
