import type { Db, Tx } from "../database/types";
import { ABOUT_BODY_MAX, type AboutSaveBody, type AdminAbout, type AdminContact, type ContactSaveBody, type PublicAbout } from "../../shared/schemas/admin-shop-content";
import * as repository from "../repositories/admin-shop-content.repository";
import type { AboutRecord, ContactLinkGroup, ContactRecord, ContactValues, HighlightRow, LinkRow } from "../repositories/admin-shop-content.repository";
import { staleContent, unsupportedContent, validationFailed } from "../utils/domain-errors";
import { publicMediaUrl } from "../utils/media-url";
import type { ObjectStorage } from "../utils/object-storage";
import { richTextToPlain, sanitizeRichText } from "../utils/sanitize-rich-text";
import { discardStagingCopy, type Promotion } from "./admin-media.service";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import { applyOwnerImage } from "./owner-image";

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

// ---------------------------------------------------------------------------------------------------------------
// About: one whole document (excerpt and sanitized body in both languages, the hero and the highlights), saved in
// one transaction behind the same stale check. A first save is the first publish.

export interface AboutDeps {
  db: Db;
  /** Needed only to attach a hero image (promotion to the public bucket). */
  storage?: ObjectStorage;
  /** The public media origin, to turn an object key into the image URL. */
  mediaBaseUrl?: string;
}

const heroUrl = (mediaBaseUrl: string | undefined, objectKey: string) => publicMediaUrl(mediaBaseUrl ?? "", objectKey);

function toAdminAbout(record: AboutRecord, highlights: HighlightRow[], mediaBaseUrl?: string): AdminAbout {
  return {
    published: record.excerptFa !== null,
    excerptFa: record.excerptFa ?? "",
    excerptEn: record.excerptEn ?? "",
    bodyHtmlFa: record.bodyHtmlFa ?? "",
    bodyHtmlEn: record.bodyHtmlEn ?? "",
    highlights,
    image: record.hero
      ? { mediaObjectId: record.hero.mediaObjectId, url: heroUrl(mediaBaseUrl, record.hero.objectKey), width: record.hero.width, height: record.hero.height, altFa: record.hero.altFa, altEn: record.hero.altEn }
      : null,
    updatedAt: record.updatedAt.toISOString(),
    updatedByName: record.updatedByName,
  };
}

export async function getAbout({ db, mediaBaseUrl }: AboutDeps): Promise<AdminAbout> {
  const [record, highlights] = await Promise.all([repository.readAbout(db), repository.listHighlights(db)]);
  return toAdminAbout(record, highlights, mediaBaseUrl);
}

/** The public read: both languages in one response, only what is set, and `{ published: false }` before the first save. */
export async function getPublicAbout({ db, mediaBaseUrl }: AboutDeps): Promise<PublicAbout> {
  const record = await repository.readAbout(db);
  if (record.excerptFa === null || record.excerptEn === null || record.bodyHtmlFa === null || record.bodyHtmlEn === null) return { published: false };
  const highlights = await repository.listHighlights(db);
  return {
    published: true,
    excerpt: { fa: record.excerptFa, en: record.excerptEn },
    bodyHtml: { fa: record.bodyHtmlFa, en: record.bodyHtmlEn },
    ...(highlights.length > 0 && { highlights: highlights.map((row) => ({ title: { fa: row.titleFa, en: row.titleEn }, line: { fa: row.lineFa, en: row.lineEn } })) }),
    ...(record.hero && {
      hero: { url: heroUrl(mediaBaseUrl, record.hero.objectKey), width: record.hero.width, height: record.hero.height, alt: { fa: record.hero.altFa, en: record.hero.altEn } },
    }),
  };
}

const sameHighlights = (a: readonly HighlightRow[], b: readonly HighlightRow[]) =>
  a.length === b.length && a.every((row, index) => row.titleFa === b[index]!.titleFa && row.titleEn === b[index]!.titleEn && row.lineFa === b[index]!.lineFa && row.lineEn === b[index]!.lineEn);

/** Sanitizes both bodies: a body the sanitizer changed is refused as `unsupported_content`, an empty or oversized one as a field error. */
function sanitizeBodies(body: AboutSaveBody): { bodyHtmlFa: string; bodyHtmlEn: string } {
  const rejected: string[] = [];
  const fieldErrors: Record<string, string[]> = {};
  const stored = {} as { bodyHtmlFa: string; bodyHtmlEn: string };
  for (const key of ["bodyHtmlFa", "bodyHtmlEn"] as const) {
    const result = sanitizeRichText(body[key]);
    if (result.changed) rejected.push(key);
    else if (richTextToPlain(result.html) === "") fieldErrors[key] = ["required"];
    else if (result.html.length > ABOUT_BODY_MAX) fieldErrors[key] = ["too_long"];
    stored[key] = result.html;
  }
  if (rejected.length > 0) throw unsupportedContent(rejected);
  if (Object.keys(fieldErrors).length > 0) throw validationFailed(fieldErrors);
  return stored;
}

export async function saveAbout(deps: AboutDeps, context: AuditContext, body: AboutSaveBody): Promise<AdminAbout> {
  const bodies = sanitizeBodies(body);
  let promotion: Promotion | undefined;
  const result = await auditedTransaction(deps.db, context, async (tx: Tx) => {
    const current = await repository.lockAbout(tx);
    const currentHighlights = await repository.listHighlights(tx);
    if (new Date(body.expectedUpdatedAt).getTime() !== current.updatedAt.getTime()) {
      throw staleContent(toAdminAbout(current, currentHighlights, deps.mediaBaseUrl) as unknown as Record<string, unknown>);
    }

    const applied = await applyOwnerImage(tx, deps.storage, context.actorUserId, { purpose: "about", owner: { kind: "about", id: "1" } }, body);
    promotion = applied.promotion;

    const next = { excerptFa: body.excerptFa, excerptEn: body.excerptEn, ...bodies };
    const before = current.hero?.mediaObjectId ?? null;
    let hero: "set" | "replaced" | "removed" | "alt_changed" | undefined;
    if (applied.image !== undefined) {
      const after = applied.image?.mediaObjectId ?? null;
      if (after !== before) hero = after === null ? "removed" : before === null ? "set" : "replaced";
      else if (applied.image && (applied.image.altFa !== current.hero!.altFa || applied.image.altEn !== current.hero!.altEn)) hero = "alt_changed";
    }
    const changed: string[] = [];
    if (next.excerptFa !== current.excerptFa || next.excerptEn !== current.excerptEn) changed.push("excerpt");
    if (next.bodyHtmlFa !== current.bodyHtmlFa || next.bodyHtmlEn !== current.bodyHtmlEn) changed.push("body");
    if (hero) changed.push("hero");
    const highlightsChanged = !sameHighlights(currentHighlights, body.highlights);
    if (highlightsChanged) changed.push("highlights");
    if (changed.length === 0) {
      promotion = undefined;
      return { result: toAdminAbout(current, currentHighlights, deps.mediaBaseUrl), audit: null };
    }

    await repository.applyAbout(tx, next, applied.image, context.actorUserId);
    if (highlightsChanged) await repository.replaceHighlights(tx, body.highlights);

    // Areas and counts only: no excerpt, body, highlight or alt text ever reaches the audit trail.
    const summary: Record<string, unknown> = { changed };
    if (hero) summary.hero = hero;
    if (highlightsChanged) summary.highlights = { count: body.highlights.length };
    if (current.excerptFa === null) summary.firstPublish = true;
    return {
      result: toAdminAbout(await repository.readAbout(tx), await repository.listHighlights(tx), deps.mediaBaseUrl),
      audit: { action: "shop_about.update", entityType: "shop_about", entityId: "1", changeSummary: summary },
    };
  });
  if (promotion && deps.storage) await discardStagingCopy(deps.storage, promotion);
  return result;
}
