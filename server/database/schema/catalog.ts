import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz, toman, updatedAt, uuidPk } from "./_helpers";
import { users } from "./identity";
import {
  mediaBucketEnum,
  mediaPurposeEnum,
  perfumeAvailabilityEnum,
  perfumeGenderEnum,
  perfumeStatusEnum,
  perfumeTemperatureEnum,
} from "./enums";

// Registry of stored objects (RustFS). `order_items` references it with ON DELETE RESTRICT, so an
// object that a historical order line still shows can never be removed from this table.
export const mediaObjects = pgTable(
  "media_objects",
  {
    id: uuidPk(),
    bucket: mediaBucketEnum().notNull(),
    objectKey: text().notNull(),
    mimeType: text().notNull(),
    byteSize: integer().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    // What the upload is for and who made it: both set by the admin upload pipeline, so the owner
    // save can check a staged object belongs to the same admin and the right kind of record. Null
    // only for objects that predate the pipeline (seeds, fixtures).
    purpose: mediaPurposeEnum(),
    uploadedByUserId: uuid().references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("media_objects_uploader_idx").on(t.uploadedByUserId, t.createdAt),
    uniqueIndex("media_objects_bucket_key_unique").on(t.bucket, t.objectKey),
    check("media_objects_mime_allowed", sql`${t.mimeType} IN ('image/jpeg', 'image/png', 'image/webp')`),
    check("media_objects_size_limit", sql`${t.byteSize} > 0 AND ${t.byteSize} <= 10485760`),
    check("media_objects_dimensions_positive", sql`${t.width} > 0 AND ${t.height} > 0`),
  ],
);

// Deleting a brand / note / occasion is only possible while no perfume references it; the
// RESTRICT foreign keys below make the database enforce that. There is no archive state.
export const brands = pgTable(
  "brands",
  {
    id: uuidPk(),
    nameEn: text().notNull(),
    nameFa: text(),
    imageMediaObjectId: uuid().references(() => mediaObjects.id, { onDelete: "restrict" }),
    imageAltFa: text(),
    imageAltEn: text(),
    searchText: text().notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("brands_name_en_not_blank", sql`btrim(${t.nameEn}) <> ''`),
    check(
      "brands_image_requires_alt",
      sql`${t.imageMediaObjectId} IS NULL OR (btrim(coalesce(${t.imageAltFa}, '')) <> '' AND btrim(coalesce(${t.imageAltEn}, '')) <> '')`,
    ),
    index("brands_search_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    // The English official name is unique ignoring case and surrounding spaces (admin-taxonomy spec).
    uniqueIndex("brands_name_en_unique").on(sql`lower(btrim(${t.nameEn}))`),
  ],
);

export const scentNotes = pgTable(
  "scent_notes",
  {
    id: uuidPk(),
    nameFa: text().notNull(),
    nameEn: text().notNull(),
    imageMediaObjectId: uuid().references(() => mediaObjects.id, { onDelete: "restrict" }),
    imageAltFa: text(),
    imageAltEn: text(),
    searchText: text().notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("scent_notes_names_not_blank", sql`btrim(${t.nameFa}) <> '' AND btrim(${t.nameEn}) <> ''`),
    check(
      "scent_notes_image_requires_alt",
      sql`${t.imageMediaObjectId} IS NULL OR (btrim(coalesce(${t.imageAltFa}, '')) <> '' AND btrim(coalesce(${t.imageAltEn}, '')) <> '')`,
    ),
    index("scent_notes_search_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    uniqueIndex("scent_notes_name_en_unique").on(sql`lower(btrim(${t.nameEn}))`),
  ],
);

export const occasions = pgTable(
  "occasions",
  {
    id: uuidPk(),
    nameFa: text().notNull(),
    nameEn: text().notNull(),
    searchText: text().notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("occasions_names_not_blank", sql`btrim(${t.nameFa}) <> '' AND btrim(${t.nameEn}) <> ''`),
    index("occasions_search_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    uniqueIndex("occasions_name_en_unique").on(sql`lower(btrim(${t.nameEn}))`),
  ],
);

// Global bottle sizes. A row exists once staged; it becomes purchasable only when `enabled`.
// Prices may exist for a staged (not yet enabled) size.
export const bottleSizes = pgTable(
  "bottle_sizes",
  {
    id: uuidPk(),
    sizeMl: integer().notNull(),
    enabled: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("bottle_sizes_size_ml_unique").on(t.sizeMl),
    check("bottle_sizes_size_positive", sql`${t.sizeMl} > 0`),
  ],
);

// Perfumes are never hard-deleted in v1 (archive only). Drafts may be incomplete, so content
// columns are nullable; the CHECK below enforces column-level completeness once published.
// Cross-table publication rules (images, notes, occasions, prices) are enforced by the service.
export const perfumes = pgTable(
  "perfumes",
  {
    id: uuidPk(),
    slug: text(),
    nameFa: text(),
    nameEn: text(),
    descriptionFa: text(),
    descriptionEn: text(),
    brandId: uuid().references(() => brands.id, { onDelete: "restrict" }),
    gender: perfumeGenderEnum(),
    temperature: perfumeTemperatureEnum(),
    status: perfumeStatusEnum().notNull().default("draft"),
    availability: perfumeAvailabilityEnum().notNull().default("available"),
    publishedAt: timestamptz(),
    searchText: text().notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("perfumes_slug_unique").on(t.slug),
    index("perfumes_listing_idx").on(t.status, t.publishedAt.desc(), t.slug),
    // The admin Products list: newest-updated first, id as the stable tie-break.
    index("perfumes_updated_idx").on(t.updatedAt.desc(), t.id.desc()),
    index("perfumes_brand_idx").on(t.brandId),
    index("perfumes_gender_idx").on(t.gender),
    index("perfumes_temperature_idx").on(t.temperature),
    index("perfumes_search_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    // Keeps `perfumes.slug` always equal to a slug row owned by this perfume (Q5).
    foreignKey({
      name: "perfumes_slug_owned_fk",
      columns: [t.id, t.slug],
      foreignColumns: [perfumeSlugs.perfumeId, perfumeSlugs.slug],
    }).onDelete("restrict"),
    check(
      "perfumes_published_complete",
      sql`${t.status} <> 'published' OR (
        btrim(coalesce(${t.slug}, '')) <> ''
        AND btrim(coalesce(${t.nameFa}, '')) <> '' AND btrim(coalesce(${t.nameEn}, '')) <> ''
        AND btrim(coalesce(${t.descriptionFa}, '')) <> '' AND btrim(coalesce(${t.descriptionEn}, '')) <> ''
        AND ${t.brandId} IS NOT NULL AND ${t.gender} IS NOT NULL AND ${t.temperature} IS NOT NULL
        AND ${t.publishedAt} IS NOT NULL
      )`,
    ),
  ],
);

// Every slug a perfume has ever had. A single table is what lets the database reject a new slug
// that equals ANY existing or historical slug. Non-current rows are permanent 301 redirects.
export const perfumeSlugs = pgTable(
  "perfume_slugs",
  {
    id: uuidPk(),
    perfumeId: uuid()
      .notNull()
      .references((): import("drizzle-orm/pg-core").AnyPgColumn => perfumes.id, {
        onDelete: "restrict",
      }),
    slug: text().notNull(),
    isCurrent: boolean().notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("perfume_slugs_slug_unique").on(t.slug),
    // A constraint (not an index) so it exists before the composite FK on `perfumes` is added.
    unique("perfume_slugs_perfume_slug_unique").on(t.perfumeId, t.slug),
    uniqueIndex("perfume_slugs_one_current_unique")
      .on(t.perfumeId)
      .where(sql`${t.isCurrent}`),
    check("perfume_slugs_url_safe", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  ],
);

export const perfumeSizePrices = pgTable(
  "perfume_size_prices",
  {
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
    bottleSizeId: uuid()
      .notNull()
      .references(() => bottleSizes.id, { onDelete: "restrict" }),
    priceToman: toman().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.perfumeId, t.bottleSizeId] }),
    // The primary key leads with `perfume_id`; coverage counts and the delete check go by size.
    index("perfume_size_prices_size_idx").on(t.bottleSizeId),
    check("perfume_size_prices_positive", sql`${t.priceToman} > 0`),
  ],
);

export const perfumeImages = pgTable(
  "perfume_images",
  {
    id: uuidPk(),
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
    mediaObjectId: uuid()
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "restrict" }),
    altFa: text(),
    altEn: text(),
    position: integer().notNull(),
    isPrimary: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    // `position` is intentionally NOT unique: reordering rewrites positions in one transaction
    // and ties are broken by id. Exactly-one-primary is enforced as at-most-one here plus service.
    index("perfume_images_order_idx").on(t.perfumeId, t.position, t.id),
    uniqueIndex("perfume_images_media_unique").on(t.perfumeId, t.mediaObjectId),
    uniqueIndex("perfume_images_one_primary_unique")
      .on(t.perfumeId)
      .where(sql`${t.isPrimary}`),
    check("perfume_images_position_nonnegative", sql`${t.position} >= 0`),
  ],
);

export const perfumeScentNotes = pgTable(
  "perfume_scent_notes",
  {
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
    scentNoteId: uuid()
      .notNull()
      .references(() => scentNotes.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.perfumeId, t.scentNoteId] }),
    index("perfume_scent_notes_note_idx").on(t.scentNoteId),
  ],
);

export const perfumeOccasions = pgTable(
  "perfume_occasions",
  {
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
    occasionId: uuid()
      .notNull()
      .references(() => occasions.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.perfumeId, t.occasionId] }),
    index("perfume_occasions_occasion_idx").on(t.occasionId),
  ],
);

export const perfumeDetailRows = pgTable(
  "perfume_detail_rows",
  {
    id: uuidPk(),
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
    position: integer().notNull(),
    labelFa: text().notNull(),
    valueFa: text().notNull(),
    labelEn: text().notNull(),
    valueEn: text().notNull(),
  },
  (t) => [
    index("perfume_detail_rows_order_idx").on(t.perfumeId, t.position, t.id),
    check("perfume_detail_rows_position_nonnegative", sql`${t.position} >= 0`),
    check(
      "perfume_detail_rows_not_blank",
      sql`btrim(${t.labelFa}) <> '' AND btrim(${t.valueFa}) <> '' AND btrim(${t.labelEn}) <> '' AND btrim(${t.valueEn}) <> ''`,
    ),
  ],
);
