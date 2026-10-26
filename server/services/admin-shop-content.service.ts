import type { Db, Tx } from "../database/types";
import type { AdminContact, ContactSaveBody } from "../../shared/schemas/admin-shop-content";
import * as repository from "../repositories/admin-shop-content.repository";
import type { ContactLinkGroup, ContactRecord, ContactValues, LinkRow } from "../repositories/admin-shop-content.repository";
import { staleContent } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

// The Shop content admin API (.specs/admin-shop-content/spec.md). The Contact document is saved as a whole:
// lock the record, check the version the admin loaded, replace the fields and both link lists in one
// transaction, and audit only what changed. A save that changes nothing writes and audits nothing.

export interface ShopContentDeps {
  db: Db;
}

const GROUPS = ["messaging", "social"] as const satisfies readonly ContactLinkGroup[];

interface ContactLinks {
  messaging: LinkRow[];
  social: LinkRow[];
}

function toContact(record: ContactRecord, links: ContactLinks): AdminContact {
  const values = [record.supportEmail, record.supportPhone, record.businessHoursFa, record.businessHoursEn, record.physicalAddressFa, record.physicalAddressEn, record.mapsUrl];
  return {
    email: record.supportEmail,
    phone: record.supportPhone,
    hoursFa: record.businessHoursFa,
    hoursEn: record.businessHoursEn,
    addressFa: record.physicalAddressFa,
    addressEn: record.physicalAddressEn,
    mapsUrl: record.mapsUrl,
    messagingLinks: links.messaging,
    socialLinks: links.social,
    updatedAt: record.updatedAt.toISOString(),
    updatedByName: record.updatedByName,
    configured: values.some((value) => value !== null) || links.messaging.length > 0 || links.social.length > 0,
  };
}

async function readLinks(db: Db | Tx): Promise<ContactLinks> {
  const [messaging, social] = await Promise.all(GROUPS.map((group) => repository.listLinks(db, group)));
  return { messaging: messaging!, social: social! };
}

export async function getContact({ db }: ShopContentDeps): Promise<AdminContact> {
  return toContact(await repository.readContact(db), await readLinks(db));
}

const sameLinks = (a: readonly LinkRow[], b: readonly LinkRow[]) => a.length === b.length && a.every((row, index) => row.platform === b[index]!.platform && row.url === b[index]!.url);

/** The locales whose text differs, as flags only: hours and address text never reach the audit trail. */
const changedLocales = (before: [string | null, string | null], after: [string | null, string | null]) => (["fa", "en"] as const).filter((_, index) => before[index] !== after[index]);

export async function saveContact({ db }: ShopContentDeps, context: AuditContext, body: ContactSaveBody): Promise<AdminContact> {
  return auditedTransaction(db, context, async (tx: Tx) => {
    const current = await repository.lockContact(tx);
    const currentLinks = await readLinks(tx);
    if (new Date(body.expectedUpdatedAt).getTime() !== current.updatedAt.getTime()) throw staleContent(toContact(current, currentLinks) as unknown as Record<string, unknown>);

    const next: ContactValues = {
      supportEmail: body.email,
      supportPhone: body.phone,
      businessHoursFa: body.hoursFa,
      businessHoursEn: body.hoursEn,
      physicalAddressFa: body.addressFa,
      physicalAddressEn: body.addressEn,
      mapsUrl: body.mapsUrl,
    };
    const nextLinks: ContactLinks = { messaging: body.messagingLinks, social: body.socialLinks };

    const hours = changedLocales([current.businessHoursFa, current.businessHoursEn], [next.businessHoursFa, next.businessHoursEn]);
    const address = changedLocales([current.physicalAddressFa, current.physicalAddressEn], [next.physicalAddressFa, next.physicalAddressEn]);
    const changedLists = GROUPS.filter((group) => !sameLinks(currentLinks[group], nextLinks[group]));
    const old: Record<string, unknown> = {};
    const now: Record<string, unknown> = {};
    for (const [key, before, after] of [
      ["phone", current.supportPhone, next.supportPhone],
      ["email", current.supportEmail, next.supportEmail],
      ["mapsUrl", current.mapsUrl, next.mapsUrl],
    ] as const) {
      if (before !== after) {
        old[key] = before;
        now[key] = after;
      }
    }
    if (Object.keys(old).length === 0 && hours.length === 0 && address.length === 0 && changedLists.length === 0) {
      return { result: toContact(current, currentLinks), audit: null };
    }

    await repository.applyContact(tx, next, context.actorUserId);
    for (const group of changedLists) await repository.replaceLinks(tx, group, nextLinks[group]);

    const summary: Record<string, unknown> = {};
    if (Object.keys(old).length > 0) Object.assign(summary, { old, new: now });
    if (hours.length > 0) summary.hours = hours;
    if (address.length > 0) summary.address = address;
    // Platform labels are short admin-typed names, allowed in the summary; URLs are not.
    for (const group of changedLists) summary[group] = { count: nextLinks[group].length, platforms: nextLinks[group].map((row) => row.platform) };

    return {
      result: toContact(await repository.readContact(tx), await readLinks(tx)),
      audit: { action: "shop_contact.update", entityType: "shop_contact", entityId: "1", changeSummary: summary },
    };
  });
}
