import { asc, count } from "drizzle-orm";
import type { Executor } from "../database/types";
import { faqs, shopContact, shopContactLinks } from "../database/schema";

export async function findContact(db: Executor) {
  const [row] = await db
    .select({
      supportPhone: shopContact.supportPhone,
      supportEmail: shopContact.supportEmail,
      businessHoursFa: shopContact.businessHoursFa,
      businessHoursEn: shopContact.businessHoursEn,
      physicalAddressFa: shopContact.physicalAddressFa,
      physicalAddressEn: shopContact.physicalAddressEn,
      mapsUrl: shopContact.mapsUrl,
    })
    .from(shopContact)
    .limit(1);
  return row ?? null;
}

export function listContactLinks(db: Executor) {
  return db
    .select({
      group: shopContactLinks.group,
      platform: shopContactLinks.platform,
      url: shopContactLinks.url,
      position: shopContactLinks.position,
    })
    .from(shopContactLinks)
    .orderBy(asc(shopContactLinks.position), asc(shopContactLinks.id));
}

export async function countFaqs(db: Executor) {
  const [row] = await db.select({ total: count() }).from(faqs);
  return row?.total ?? 0;
}

/** Every saved FAQ in the admin-defined order (position, then id). */
export function listFaqs(db: Executor) {
  return db
    .select({
      id: faqs.id,
      questionFa: faqs.questionFa,
      questionEn: faqs.questionEn,
      answerFa: faqs.answerFa,
      answerEn: faqs.answerEn,
    })
    .from(faqs)
    .orderBy(asc(faqs.position), asc(faqs.id));
}
