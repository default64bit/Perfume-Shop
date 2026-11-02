/**
 * Iran's 31 provinces (profile spec "Saved addresses"; decision log "Province is a fixed list").
 * The single source for addresses, order delivery snapshots and delivery corrections: they store
 * only `key`, and the names follow the viewer's language. Adding a province later is a small
 * migration that extends the `CHECK` constraints and this list together.
 */
export interface Province {
  key: string;
  fa: string;
  en: string;
}

export const PROVINCES = [
  { key: "east-azerbaijan", fa: "آذربایجان شرقی", en: "East Azerbaijan" },
  { key: "west-azerbaijan", fa: "آذربایجان غربی", en: "West Azerbaijan" },
  { key: "ardabil", fa: "اردبیل", en: "Ardabil" },
  { key: "isfahan", fa: "اصفهان", en: "Isfahan" },
  { key: "alborz", fa: "البرز", en: "Alborz" },
  { key: "ilam", fa: "ایلام", en: "Ilam" },
  { key: "bushehr", fa: "بوشهر", en: "Bushehr" },
  { key: "tehran", fa: "تهران", en: "Tehran" },
  { key: "chaharmahal-and-bakhtiari", fa: "چهارمحال و بختیاری", en: "Chaharmahal and Bakhtiari" },
  { key: "south-khorasan", fa: "خراسان جنوبی", en: "South Khorasan" },
  { key: "razavi-khorasan", fa: "خراسان رضوی", en: "Razavi Khorasan" },
  { key: "north-khorasan", fa: "خراسان شمالی", en: "North Khorasan" },
  { key: "khuzestan", fa: "خوزستان", en: "Khuzestan" },
  { key: "zanjan", fa: "زنجان", en: "Zanjan" },
  { key: "semnan", fa: "سمنان", en: "Semnan" },
  { key: "sistan-and-baluchestan", fa: "سیستان و بلوچستان", en: "Sistan and Baluchestan" },
  { key: "fars", fa: "فارس", en: "Fars" },
  { key: "qazvin", fa: "قزوین", en: "Qazvin" },
  { key: "qom", fa: "قم", en: "Qom" },
  { key: "kurdistan", fa: "کردستان", en: "Kurdistan" },
  { key: "kerman", fa: "کرمان", en: "Kerman" },
  { key: "kermanshah", fa: "کرمانشاه", en: "Kermanshah" },
  { key: "kohgiluyeh-and-boyer-ahmad", fa: "کهگیلویه و بویراحمد", en: "Kohgiluyeh and Boyer-Ahmad" },
  { key: "golestan", fa: "گلستان", en: "Golestan" },
  { key: "gilan", fa: "گیلان", en: "Gilan" },
  { key: "lorestan", fa: "لرستان", en: "Lorestan" },
  { key: "mazandaran", fa: "مازندران", en: "Mazandaran" },
  { key: "markazi", fa: "مرکزی", en: "Markazi" },
  { key: "hormozgan", fa: "هرمزگان", en: "Hormozgan" },
  { key: "hamadan", fa: "همدان", en: "Hamadan" },
  { key: "yazd", fa: "یزد", en: "Yazd" },
] as const satisfies readonly Province[];

export type ProvinceKey = (typeof PROVINCES)[number]["key"];

export const PROVINCE_KEYS = PROVINCES.map((province) => province.key) as [ProvinceKey, ...ProvinceKey[]];
