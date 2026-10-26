import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz, toman, updatedAt, uuidPk } from "./_helpers";
import { contactLinkGroupEnum, contactMessageStatusEnum, localeEnum, policyPageKeyEnum } from "./enums";
import { mediaObjects } from "./catalog";
import { users } from "./identity";

// Singleton commercial settings (id is always 1; the row is created by a migration, never seeded
// with business values). NULL means "not configured": the application must never treat it as 0.
// `revision` is bumped on every delivery-fee / threshold / gift-wrap change so checkout quotes
// built against older settings can be rejected.
export const shopSettings = pgTable(
  "shop_settings",
  {
    id: smallint().primaryKey().default(1),
    deliveryFeeToman: toman(),
    freeDeliveryThresholdToman: toman(),
    giftWrapFeeToman: toman(),
    trackingUrlPrefix: text(),
    revision: integer().notNull().default(1),
    updatedAt: updatedAt(),
    updatedBy: uuid().references(() => users.id, { onDelete: "restrict" }),
  },
  (t) => [
    check("shop_settings_singleton", sql`${t.id} = 1`),
    check("shop_settings_delivery_fee_nonnegative", sql`${t.deliveryFeeToman} IS NULL OR ${t.deliveryFeeToman} >= 0`),
    check("shop_settings_threshold_positive", sql`${t.freeDeliveryThresholdToman} IS NULL OR ${t.freeDeliveryThresholdToman} > 0`),
    check("shop_settings_gift_wrap_positive", sql`${t.giftWrapFeeToman} IS NULL OR ${t.giftWrapFeeToman} > 0`),
    check("shop_settings_tracking_prefix_scheme", sql`${t.trackingUrlPrefix} IS NULL OR ${t.trackingUrlPrefix} ~* '^https?://'`),
    check("shop_settings_revision_positive", sql`${t.revision} >= 1`),
  ],
);

// Singleton public contact info. Every field is optional; unset fields are omitted publicly.
export const shopContact = pgTable(
  "shop_contact",
  {
    id: smallint().primaryKey().default(1),
    supportPhone: text(),
    supportEmail: text(),
    businessHoursFa: text(),
    businessHoursEn: text(),
    physicalAddressFa: text(),
    physicalAddressEn: text(),
    // One locale-neutral maps link for the address; public only while an address exists (shop-content spec).
    mapsUrl: text(),
    updatedAt: updatedAt(),
    updatedBy: uuid().references(() => users.id, { onDelete: "restrict" }),
  },
  (t) => [
    check("shop_contact_singleton", sql`${t.id} = 1`),
    check("shop_contact_maps_url_scheme", sql`${t.mapsUrl} IS NULL OR (${t.mapsUrl} ~* '^https?://' AND char_length(${t.mapsUrl}) <= 2000)`),
  ],
);

// Messaging / social links as rows so no platform list is hard-coded.
export const shopContactLinks = pgTable(
  "shop_contact_links",
  {
    id: uuidPk(),
    group: contactLinkGroupEnum().notNull(),
    platform: text().notNull(),
    url: text().notNull(),
    position: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Labels are unique per group ignoring case ("Telegram" and "telegram" are the same platform).
    uniqueIndex("shop_contact_links_platform_unique").on(t.group, sql`lower(${t.platform})`),
    check("shop_contact_links_url_scheme", sql`${t.url} ~* '^https?://'`),
  ],
);

// Singleton About content. Excerpt and body are validated and written together in both locales,
// so either all four are set or none are. Bodies are server-sanitized HTML.
export const shopAbout = pgTable(
  "shop_about",
  {
    id: smallint().primaryKey().default(1),
    excerptFa: text(),
    excerptEn: text(),
    bodyHtmlFa: text(),
    bodyHtmlEn: text(),
    // The optional hero image; an image requires both alt texts (the same rule brand images use).
    heroImageMediaObjectId: uuid().references(() => mediaObjects.id, { onDelete: "restrict" }),
    heroImageAltFa: text(),
    heroImageAltEn: text(),
    updatedAt: updatedAt(),
    updatedBy: uuid().references(() => users.id, { onDelete: "restrict" }),
  },
  (t) => [
    check("shop_about_singleton", sql`${t.id} = 1`),
    check(
      "shop_about_hero_requires_alt",
      sql`${t.heroImageMediaObjectId} IS NULL OR (btrim(coalesce(${t.heroImageAltFa}, '')) <> '' AND btrim(coalesce(${t.heroImageAltEn}, '')) <> '')`,
    ),
    check(
      "shop_about_all_or_nothing",
      sql`(${t.excerptFa} IS NULL AND ${t.excerptEn} IS NULL AND ${t.bodyHtmlFa} IS NULL AND ${t.bodyHtmlEn} IS NULL)
        OR (btrim(coalesce(${t.excerptFa}, '')) <> '' AND btrim(coalesce(${t.excerptEn}, '')) <> ''
        AND btrim(coalesce(${t.bodyHtmlFa}, '')) <> '' AND btrim(coalesce(${t.bodyHtmlEn}, '')) <> '')`,
    ),
  ],
);

// 0 to 3 highlights under the About header, replaced as a set inside the save's transaction. All four texts are required.
export const shopAboutHighlights = pgTable(
  "shop_about_highlights",
  {
    position: smallint().primaryKey(),
    titleFa: text().notNull(),
    titleEn: text().notNull(),
    lineFa: text().notNull(),
    lineEn: text().notNull(),
  },
  (t) => [
    check("shop_about_highlights_position", sql`${t.position} BETWEEN 1 AND 3`),
    check(
      "shop_about_highlights_texts",
      sql`btrim(${t.titleFa}) <> '' AND btrim(${t.titleEn}) <> '' AND btrim(${t.lineFa}) <> '' AND btrim(${t.lineEn}) <> ''
        AND char_length(${t.titleFa}) <= 40 AND char_length(${t.titleEn}) <= 40 AND char_length(${t.lineFa}) <= 120 AND char_length(${t.lineEn}) <= 120`,
    ),
  ],
);

// The four fixed policy pages (rows created by a migration). Public only while `publishedAt` is set,
// which requires both locale bodies.
export const policyPages = pgTable(
  "policy_pages",
  {
    key: policyPageKeyEnum().primaryKey(),
    bodyHtmlFa: text(),
    bodyHtmlEn: text(),
    publishedAt: timestamptz(),
    updatedAt: updatedAt(),
    updatedBy: uuid().references(() => users.id, { onDelete: "restrict" }),
  },
  (t) => [
    check(
      "policy_pages_published_has_both_locales",
      sql`${t.publishedAt} IS NULL OR (btrim(coalesce(${t.bodyHtmlFa}, '')) <> '' AND btrim(coalesce(${t.bodyHtmlEn}, '')) <> '')`,
    ),
  ],
);

// FAQ rows are never seeded. Every saved row is public immediately; deleting all hides the section.
export const faqs = pgTable(
  "faqs",
  {
    id: uuidPk(),
    position: integer().notNull(),
    questionFa: text().notNull(),
    questionEn: text().notNull(),
    answerFa: text().notNull(),
    answerEn: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Not unique on purpose: reordering rewrites positions in one transaction; ties break by id.
    index("faqs_order_idx").on(t.position, t.id),
    check(
      "faqs_not_blank",
      sql`btrim(${t.questionFa}) <> '' AND btrim(${t.questionEn}) <> '' AND btrim(${t.answerFa}) <> '' AND btrim(${t.answerEn}) <> ''`,
    ),
  ],
);

// A message a guest or signed-in shopper sent from the Contact page (shop-content spec "Contact messages").
// It is `new` until an admin marks it `handled`; there is no reopen, edit or delete. The retention purge clears
// the personal columns and the user reference and sets `personalPurgedAt`, keeping the id, language, status and
// timestamps. Rate limits are counted from this table, so the hashed IP and the phone are indexed by time.
export const contactMessages = pgTable(
  "contact_messages",
  {
    id: uuidPk(),
    userId: uuid().references(() => users.id, { onDelete: "restrict" }),
    givenName: text(),
    familyName: text(),
    // Canonical `+98` form (mobile or landline); syntax checked only, never verified.
    phoneE164: text("phone_e164"),
    body: text(),
    locale: localeEnum().notNull(),
    // An HMAC of the caller's IP, never the address itself.
    ipHash: text(),
    // The single-use form token's id: unique, so it doubles as the idempotency key of the submit.
    tokenId: text().notNull(),
    status: contactMessageStatusEnum().notNull().default("new"),
    handledAt: timestamptz(),
    handledBy: uuid().references(() => users.id, { onDelete: "restrict" }),
    personalPurgedAt: timestamptz(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("contact_messages_token_id_unique").on(t.tokenId),
    index("contact_messages_status_created_idx").on(t.status, t.createdAt, t.id),
    index("contact_messages_ip_hash_created_idx").on(t.ipHash, t.createdAt),
    index("contact_messages_phone_created_idx").on(t.phoneE164, t.createdAt),
    index("contact_messages_user_created_idx")
      .on(t.userId, t.createdAt)
      .where(sql`${t.userId} IS NOT NULL`),
    check(
      "contact_messages_handled_consistent",
      sql`(${t.status} = 'new' AND ${t.handledAt} IS NULL AND ${t.handledBy} IS NULL)
        OR (${t.status} = 'handled' AND ${t.handledAt} IS NOT NULL AND ${t.handledBy} IS NOT NULL)`,
    ),
    check(
      "contact_messages_personal_until_purged",
      sql`${t.personalPurgedAt} IS NOT NULL
        OR (${t.givenName} IS NOT NULL AND ${t.familyName} IS NOT NULL AND ${t.phoneE164} IS NOT NULL AND ${t.body} IS NOT NULL)`,
    ),
  ],
);
