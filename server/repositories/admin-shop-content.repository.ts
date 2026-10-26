import { asc, eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { mediaObjects, shopAbout, shopAboutHighlights, shopContact, shopContactLinks, users } from "../database/schema";

export interface ContactValues {
  supportEmail: string | null;
  supportPhone: string | null;
  businessHoursFa: string | null;
  businessHoursEn: string | null;
  physicalAddressFa: string | null;
  physicalAddressEn: string | null;
  mapsUrl: string | null;
}

export interface ContactRecord extends ContactValues {
  updatedAt: Date;
  updatedByName: string | null;
}

export type ContactLinkGroup = "messaging" | "social";
export interface LinkRow {
  platform: string;
  url: string;
}

const columns = {
  supportEmail: shopContact.supportEmail,
  supportPhone: shopContact.supportPhone,
  businessHoursFa: shopContact.businessHoursFa,
  businessHoursEn: shopContact.businessHoursEn,
  physicalAddressFa: shopContact.physicalAddressFa,
  physicalAddressEn: shopContact.physicalAddressEn,
  mapsUrl: shopContact.mapsUrl,
  updatedAt: shopContact.updatedAt,
  updatedByName: sql<string | null>`coalesce(nullif(btrim(concat_ws(' ', ${users.givenName}, ${users.familyName})), ''), ${users.phoneE164})`,
};

function selectContact(db: Executor) {
  return db.select(columns).from(shopContact).leftJoin(users, eq(users.id, shopContact.updatedBy)).where(eq(shopContact.id, 1));
}

/** The singleton contact row (created by migration) with the last editor's name. */
export async function readContact(db: Executor): Promise<ContactRecord> {
  const [row] = await selectContact(db).limit(1);
  return row!;
}

/** Locks the contact row for the rest of the transaction, so two saves are serialised. */
export async function lockContact(tx: Executor): Promise<ContactRecord> {
  const [row] = await selectContact(tx).for("update", { of: shopContact }).limit(1);
  return row!;
}

export async function listLinks(db: Executor, group: ContactLinkGroup): Promise<LinkRow[]> {
  return db
    .select({ platform: shopContactLinks.platform, url: shopContactLinks.url })
    .from(shopContactLinks)
    .where(eq(shopContactLinks.group, group))
    .orderBy(asc(shopContactLinks.position), asc(shopContactLinks.id));
}

/** Writes the values, the editor and a new version (every save that changes anything moves the version, links included). */
export async function applyContact(tx: Executor, values: ContactValues, editorId: string): Promise<void> {
  await tx
    .update(shopContact)
    .set({ ...values, updatedBy: editorId, updatedAt: sql`clock_timestamp()` })
    .where(eq(shopContact.id, 1));
}

/** Replaces one group's list as given, positions following the order. */
export async function replaceLinks(tx: Executor, group: ContactLinkGroup, rows: readonly LinkRow[]): Promise<void> {
  await tx.delete(shopContactLinks).where(eq(shopContactLinks.group, group));
  if (rows.length === 0) return;
  await tx.insert(shopContactLinks).values(rows.map((row, position) => ({ group, platform: row.platform, url: row.url, position })));
}

// ---------------------------------------------------------------------------------------------------------------
// About: the singleton record (created by migration, all text null until the first save), its hero image and
// its 0 to 3 highlights.

export interface AboutValues {
  excerptFa: string;
  excerptEn: string;
  bodyHtmlFa: string;
  bodyHtmlEn: string;
}

export interface AboutHeroRecord {
  mediaObjectId: string;
  objectKey: string;
  width: number;
  height: number;
  altFa: string;
  altEn: string;
}

export interface AboutRecord {
  excerptFa: string | null;
  excerptEn: string | null;
  bodyHtmlFa: string | null;
  bodyHtmlEn: string | null;
  hero: AboutHeroRecord | null;
  updatedAt: Date;
  updatedByName: string | null;
}

export interface HighlightRow {
  titleFa: string;
  titleEn: string;
  lineFa: string;
  lineEn: string;
}

/** What to write to the hero columns: `undefined` leaves the image alone, `null` removes it. */
export type HeroValues = { mediaObjectId: string; altFa: string; altEn: string } | null;

const aboutColumns = {
  excerptFa: shopAbout.excerptFa,
  excerptEn: shopAbout.excerptEn,
  bodyHtmlFa: shopAbout.bodyHtmlFa,
  bodyHtmlEn: shopAbout.bodyHtmlEn,
  mediaObjectId: shopAbout.heroImageMediaObjectId,
  altFa: shopAbout.heroImageAltFa,
  altEn: shopAbout.heroImageAltEn,
  objectKey: mediaObjects.objectKey,
  width: mediaObjects.width,
  height: mediaObjects.height,
  updatedAt: shopAbout.updatedAt,
  updatedByName: sql<string | null>`coalesce(nullif(btrim(concat_ws(' ', ${users.givenName}, ${users.familyName})), ''), ${users.phoneE164})`,
};

function selectAbout(db: Executor) {
  return db
    .select(aboutColumns)
    .from(shopAbout)
    .leftJoin(users, eq(users.id, shopAbout.updatedBy))
    .leftJoin(mediaObjects, eq(mediaObjects.id, shopAbout.heroImageMediaObjectId))
    .where(eq(shopAbout.id, 1));
}

type AboutRow = Awaited<ReturnType<typeof selectAbout>>[number];

function toAboutRecord(row: AboutRow): AboutRecord {
  return {
    excerptFa: row.excerptFa,
    excerptEn: row.excerptEn,
    bodyHtmlFa: row.bodyHtmlFa,
    bodyHtmlEn: row.bodyHtmlEn,
    hero: row.mediaObjectId ? { mediaObjectId: row.mediaObjectId, objectKey: row.objectKey!, width: row.width!, height: row.height!, altFa: row.altFa!, altEn: row.altEn! } : null,
    updatedAt: row.updatedAt,
    updatedByName: row.updatedByName,
  };
}

export async function readAbout(db: Executor): Promise<AboutRecord> {
  const [row] = await selectAbout(db).limit(1);
  return toAboutRecord(row!);
}

/** Locks the About row for the rest of the transaction, so two saves are serialised. */
export async function lockAbout(tx: Executor): Promise<AboutRecord> {
  const [row] = await selectAbout(tx).for("update", { of: shopAbout }).limit(1);
  return toAboutRecord(row!);
}

export async function listHighlights(db: Executor): Promise<HighlightRow[]> {
  return db
    .select({ titleFa: shopAboutHighlights.titleFa, titleEn: shopAboutHighlights.titleEn, lineFa: shopAboutHighlights.lineFa, lineEn: shopAboutHighlights.lineEn })
    .from(shopAboutHighlights)
    .orderBy(asc(shopAboutHighlights.position));
}

/** Writes the document, the editor and a new version; `hero` undefined keeps the stored image. */
export async function applyAbout(tx: Executor, values: AboutValues, hero: HeroValues | undefined, editorId: string): Promise<void> {
  await tx
    .update(shopAbout)
    .set({
      ...values,
      ...(hero === undefined ? {} : { heroImageMediaObjectId: hero?.mediaObjectId ?? null, heroImageAltFa: hero?.altFa ?? null, heroImageAltEn: hero?.altEn ?? null }),
      updatedBy: editorId,
      updatedAt: sql`clock_timestamp()`,
    })
    .where(eq(shopAbout.id, 1));
}

/** Replaces the highlight set as given, positions 1 to 3 following the order. */
export async function replaceHighlights(tx: Executor, rows: readonly HighlightRow[]): Promise<void> {
  await tx.delete(shopAboutHighlights);
  if (rows.length === 0) return;
  await tx.insert(shopAboutHighlights).values(rows.map((row, index) => ({ position: index + 1, ...row })));
}
