import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, pgTable, smallint, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz, updatedAt, uuidPk } from "./_helpers";
import { brands, mediaObjects, occasions, perfumes, scentNotes } from "./catalog";
import { perfumeGenderEnum, perfumeTemperatureEnum, promotionTargetKindEnum } from "./enums";
import { users } from "./identity";

// One Promotion: a percentage, a window, and exactly one target kind. "All products" has no target
// rows. An optional image and the two Offers switches are stored here; showing Offers is separate.
export const promotions = pgTable(
  "promotions",
  {
    id: uuidPk(),
    titleFa: text().notNull(),
    titleEn: text().notNull(),
    subtitleFa: text(),
    subtitleEn: text(),
    percentage: smallint().notNull(),
    startsAt: timestamptz().notNull(),
    endsAt: timestamptz().notNull(),
    enabled: boolean().notNull().default(true),
    showInMarquee: boolean().notNull().default(false),
    showAsBanner: boolean().notNull().default(false),
    imageMediaObjectId: uuid().references(() => mediaObjects.id, { onDelete: "restrict" }),
    imageAltFa: text(),
    imageAltEn: text(),
    targetKind: promotionTargetKindEnum().notNull().default("all"),
    createdBy: uuid().references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("promotions_window_idx").on(t.enabled, t.startsAt, t.endsAt),
    unique("promotions_id_target_kind_uq").on(t.id, t.targetKind),
    check(
      "promotions_titles",
      sql`btrim(${t.titleFa}) = ${t.titleFa} AND btrim(${t.titleEn}) = ${t.titleEn} AND char_length(${t.titleFa}) BETWEEN 1 AND 60 AND char_length(${t.titleEn}) BETWEEN 1 AND 60`,
    ),
    check(
      "promotions_subtitles",
      sql`(${t.subtitleFa} IS NULL AND ${t.subtitleEn} IS NULL) OR (btrim(${t.subtitleFa}) = ${t.subtitleFa} AND btrim(${t.subtitleEn}) = ${t.subtitleEn} AND char_length(${t.subtitleFa}) BETWEEN 1 AND 120 AND char_length(${t.subtitleEn}) BETWEEN 1 AND 120)`,
    ),
    check("promotions_percentage_range", sql`${t.percentage} BETWEEN 1 AND 99`),
    check("promotions_window_order", sql`${t.startsAt} < ${t.endsAt}`),
    check(
      "promotions_image",
      sql`(${t.imageMediaObjectId} IS NULL AND ${t.imageAltFa} IS NULL AND ${t.imageAltEn} IS NULL) OR (${t.imageMediaObjectId} IS NOT NULL AND btrim(coalesce(${t.imageAltFa}, '')) <> '' AND btrim(coalesce(${t.imageAltEn}, '')) <> '')`,
    ),
  ],
);

// One row per chosen value. The kind is copied so a composite reference makes a mixed kind impossible,
// and the check allows only the column that kind fills.
export const promotionTargets = pgTable(
  "promotion_targets",
  {
    id: uuidPk(),
    promotionId: uuid().notNull(),
    targetKind: promotionTargetKindEnum().notNull(),
    perfumeId: uuid().references(() => perfumes.id, { onDelete: "restrict" }),
    brandId: uuid().references(() => brands.id, { onDelete: "restrict" }),
    scentNoteId: uuid().references(() => scentNotes.id, { onDelete: "restrict" }),
    occasionId: uuid().references(() => occasions.id, { onDelete: "restrict" }),
    gender: perfumeGenderEnum(),
    temperature: perfumeTemperatureEnum(),
  },
  (t) => [
    foreignKey({
      name: "promotion_targets_promotion_kind_fk",
      columns: [t.promotionId, t.targetKind],
      foreignColumns: [promotions.id, promotions.targetKind],
    }).onDelete("cascade"),
    index("promotion_targets_perfume_idx").on(t.perfumeId).where(sql`${t.perfumeId} IS NOT NULL`),
    index("promotion_targets_brand_idx").on(t.brandId).where(sql`${t.brandId} IS NOT NULL`),
    index("promotion_targets_note_idx").on(t.scentNoteId).where(sql`${t.scentNoteId} IS NOT NULL`),
    index("promotion_targets_occasion_idx").on(t.occasionId).where(sql`${t.occasionId} IS NOT NULL`),
    uniqueIndex("promotion_targets_perfume_uq").on(t.promotionId, t.perfumeId).where(sql`${t.perfumeId} IS NOT NULL`),
    uniqueIndex("promotion_targets_brand_uq").on(t.promotionId, t.brandId).where(sql`${t.brandId} IS NOT NULL`),
    uniqueIndex("promotion_targets_note_uq").on(t.promotionId, t.scentNoteId).where(sql`${t.scentNoteId} IS NOT NULL`),
    uniqueIndex("promotion_targets_occasion_uq").on(t.promotionId, t.occasionId).where(sql`${t.occasionId} IS NOT NULL`),
    uniqueIndex("promotion_targets_gender_uq").on(t.promotionId).where(sql`${t.targetKind} = 'gender'`),
    uniqueIndex("promotion_targets_temperature_uq").on(t.promotionId).where(sql`${t.targetKind} = 'temperature'`),
    check(
      "promotion_targets_one_column",
      sql`(
        (${t.targetKind} = 'perfume' AND ${t.perfumeId} IS NOT NULL AND ${t.brandId} IS NULL AND ${t.scentNoteId} IS NULL AND ${t.occasionId} IS NULL AND ${t.gender} IS NULL AND ${t.temperature} IS NULL)
        OR (${t.targetKind} = 'brand' AND ${t.brandId} IS NOT NULL AND ${t.perfumeId} IS NULL AND ${t.scentNoteId} IS NULL AND ${t.occasionId} IS NULL AND ${t.gender} IS NULL AND ${t.temperature} IS NULL)
        OR (${t.targetKind} = 'note' AND ${t.scentNoteId} IS NOT NULL AND ${t.perfumeId} IS NULL AND ${t.brandId} IS NULL AND ${t.occasionId} IS NULL AND ${t.gender} IS NULL AND ${t.temperature} IS NULL)
        OR (${t.targetKind} = 'occasion' AND ${t.occasionId} IS NOT NULL AND ${t.perfumeId} IS NULL AND ${t.brandId} IS NULL AND ${t.scentNoteId} IS NULL AND ${t.gender} IS NULL AND ${t.temperature} IS NULL)
        OR (${t.targetKind} = 'gender' AND ${t.gender} IS NOT NULL AND ${t.perfumeId} IS NULL AND ${t.brandId} IS NULL AND ${t.scentNoteId} IS NULL AND ${t.occasionId} IS NULL AND ${t.temperature} IS NULL)
        OR (${t.targetKind} = 'temperature' AND ${t.temperature} IS NOT NULL AND ${t.perfumeId} IS NULL AND ${t.brandId} IS NULL AND ${t.scentNoteId} IS NULL AND ${t.occasionId} IS NULL AND ${t.gender} IS NULL)
      )`,
    ),
  ],
);
