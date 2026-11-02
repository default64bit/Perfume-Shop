-- Province keys (data-model.md "Province keys"). Free-text provinces become keys by matching either
-- name (fa or en) after normalizing like `shared/utils/provinces.ts` does: spaces and ZWNJ removed,
-- ي/ى/ئ -> ی, ك -> ک, Arabic marks removed, lowercase. If any row stays unmatched the migration stops
-- and lists them; nothing is changed then.
DO $$
DECLARE
  unmatched text;
BEGIN
  CREATE TEMP TABLE province_names (key text NOT NULL, name text NOT NULL) ON COMMIT DROP;
  INSERT INTO province_names (key, name) VALUES
  ('east-azerbaijan', 'اذربایجانشرقی'),
  ('east-azerbaijan', 'eastazerbaijan'),
  ('east-azerbaijan', 'east-azerbaijan'),
  ('west-azerbaijan', 'اذربایجانغربی'),
  ('west-azerbaijan', 'westazerbaijan'),
  ('west-azerbaijan', 'west-azerbaijan'),
  ('ardabil', 'اردبیل'),
  ('ardabil', 'ardabil'),
  ('isfahan', 'اصفهان'),
  ('isfahan', 'isfahan'),
  ('alborz', 'البرز'),
  ('alborz', 'alborz'),
  ('ilam', 'ایلام'),
  ('ilam', 'ilam'),
  ('bushehr', 'بوشهر'),
  ('bushehr', 'bushehr'),
  ('tehran', 'تهران'),
  ('tehran', 'tehran'),
  ('chaharmahal-and-bakhtiari', 'چهارمحالوبختیاری'),
  ('chaharmahal-and-bakhtiari', 'chaharmahalandbakhtiari'),
  ('chaharmahal-and-bakhtiari', 'chaharmahal-and-bakhtiari'),
  ('south-khorasan', 'خراسانجنوبی'),
  ('south-khorasan', 'southkhorasan'),
  ('south-khorasan', 'south-khorasan'),
  ('razavi-khorasan', 'خراسانرضوی'),
  ('razavi-khorasan', 'razavikhorasan'),
  ('razavi-khorasan', 'razavi-khorasan'),
  ('north-khorasan', 'خراسانشمالی'),
  ('north-khorasan', 'northkhorasan'),
  ('north-khorasan', 'north-khorasan'),
  ('khuzestan', 'خوزستان'),
  ('khuzestan', 'khuzestan'),
  ('zanjan', 'زنجان'),
  ('zanjan', 'zanjan'),
  ('semnan', 'سمنان'),
  ('semnan', 'semnan'),
  ('sistan-and-baluchestan', 'سیستانوبلوچستان'),
  ('sistan-and-baluchestan', 'sistanandbaluchestan'),
  ('sistan-and-baluchestan', 'sistan-and-baluchestan'),
  ('fars', 'فارس'),
  ('fars', 'fars'),
  ('qazvin', 'قزوین'),
  ('qazvin', 'qazvin'),
  ('qom', 'قم'),
  ('qom', 'qom'),
  ('kurdistan', 'کردستان'),
  ('kurdistan', 'kurdistan'),
  ('kerman', 'کرمان'),
  ('kerman', 'kerman'),
  ('kermanshah', 'کرمانشاه'),
  ('kermanshah', 'kermanshah'),
  ('kohgiluyeh-and-boyer-ahmad', 'کهگیلویهوبویراحمد'),
  ('kohgiluyeh-and-boyer-ahmad', 'kohgiluyehandboyer-ahmad'),
  ('kohgiluyeh-and-boyer-ahmad', 'kohgiluyeh-and-boyer-ahmad'),
  ('golestan', 'گلستان'),
  ('golestan', 'golestan'),
  ('gilan', 'گیلان'),
  ('gilan', 'gilan'),
  ('lorestan', 'لرستان'),
  ('lorestan', 'lorestan'),
  ('mazandaran', 'مازندران'),
  ('mazandaran', 'mazandaran'),
  ('markazi', 'مرکزی'),
  ('markazi', 'markazi'),
  ('hormozgan', 'هرمزگان'),
  ('hormozgan', 'hormozgan'),
  ('hamadan', 'همدان'),
  ('hamadan', 'hamadan'),
  ('yazd', 'یزد'),
  ('yazd', 'yazd');

  CREATE TEMP TABLE province_free_text ON COMMIT DROP AS
    SELECT 'addresses' AS tbl, id, province AS value FROM addresses WHERE province NOT IN (SELECT DISTINCT key FROM province_names)
    UNION ALL
    SELECT 'orders', id, delivery_province FROM orders WHERE delivery_province NOT IN (SELECT DISTINCT key FROM province_names)
    UNION ALL
    SELECT 'order_delivery_corrections', id, delivery_province FROM order_delivery_corrections WHERE delivery_province NOT IN (SELECT DISTINCT key FROM province_names);
  ALTER TABLE province_free_text ADD COLUMN key text;
  UPDATE province_free_text f SET key = n.key FROM province_names n
    WHERE n.name = lower(regexp_replace(translate(f.value, 'يىئك', 'یییک'), '[\s\u200c\u200f\u200e\u0640\u064B-\u065F\u0670]', '', 'g'));

  SELECT string_agg(format('%s %s: %L', tbl, id, value), E'\n' ORDER BY tbl, id) INTO unmatched FROM province_free_text WHERE key IS NULL;
  IF unmatched IS NOT NULL THEN
    RAISE EXCEPTION E'Province migration stopped: these rows hold a province that is not one of Iran''s 31 provinces. Correct them and run it again.\n%', unmatched;
  END IF;

  UPDATE addresses a SET province = f.key FROM province_free_text f WHERE f.tbl = 'addresses' AND f.id = a.id;
  UPDATE orders o SET delivery_province = f.key FROM province_free_text f WHERE f.tbl = 'orders' AND f.id = o.id;
  UPDATE order_delivery_corrections c SET delivery_province = f.key FROM province_free_text f WHERE f.tbl = 'order_delivery_corrections' AND f.id = c.id;
END
$$;
--> statement-breakpoint
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_province_key" CHECK ("addresses"."province" IN ('east-azerbaijan', 'west-azerbaijan', 'ardabil', 'isfahan', 'alborz', 'ilam', 'bushehr', 'tehran', 'chaharmahal-and-bakhtiari', 'south-khorasan', 'razavi-khorasan', 'north-khorasan', 'khuzestan', 'zanjan', 'semnan', 'sistan-and-baluchestan', 'fars', 'qazvin', 'qom', 'kurdistan', 'kerman', 'kermanshah', 'kohgiluyeh-and-boyer-ahmad', 'golestan', 'gilan', 'lorestan', 'mazandaran', 'markazi', 'hormozgan', 'hamadan', 'yazd'));--> statement-breakpoint
ALTER TABLE "order_delivery_corrections" ADD CONSTRAINT "order_delivery_corrections_province_key" CHECK ("order_delivery_corrections"."delivery_province" IN ('east-azerbaijan', 'west-azerbaijan', 'ardabil', 'isfahan', 'alborz', 'ilam', 'bushehr', 'tehran', 'chaharmahal-and-bakhtiari', 'south-khorasan', 'razavi-khorasan', 'north-khorasan', 'khuzestan', 'zanjan', 'semnan', 'sistan-and-baluchestan', 'fars', 'qazvin', 'qom', 'kurdistan', 'kerman', 'kermanshah', 'kohgiluyeh-and-boyer-ahmad', 'golestan', 'gilan', 'lorestan', 'mazandaran', 'markazi', 'hormozgan', 'hamadan', 'yazd'));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_province_key" CHECK ("orders"."delivery_province" IN ('east-azerbaijan', 'west-azerbaijan', 'ardabil', 'isfahan', 'alborz', 'ilam', 'bushehr', 'tehran', 'chaharmahal-and-bakhtiari', 'south-khorasan', 'razavi-khorasan', 'north-khorasan', 'khuzestan', 'zanjan', 'semnan', 'sistan-and-baluchestan', 'fars', 'qazvin', 'qom', 'kurdistan', 'kerman', 'kermanshah', 'kohgiluyeh-and-boyer-ahmad', 'golestan', 'gilan', 'lorestan', 'mazandaran', 'markazi', 'hormozgan', 'hamadan', 'yazd'));