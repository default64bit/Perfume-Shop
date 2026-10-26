import { asc, eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { shopContact, shopContactLinks, users } from "../database/schema";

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
