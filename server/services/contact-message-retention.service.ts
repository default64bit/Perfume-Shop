import type { Db } from "../database/types";
import { insertAuditEvent } from "../repositories/admin-audit.repository";
import { purgePersonalDetails } from "../repositories/contact-messages.repository";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Contact message retention (shop-content spec): days after a message was handled, or after it arrived if it never was. */
export const HANDLED_RETENTION_DAYS = 180;
export const UNHANDLED_RETENTION_DAYS = 365;

export interface ContactPurgeSummary {
  purged: number;
  handled: number;
  unhandled: number;
}

/**
 * Strips the personal details from Contact messages past either retention clock. Idempotent and safe to run
 * concurrently: a purged row is never touched again. A run that purged something writes one system-actor audit
 * event holding counts only; a run that purged nothing writes none.
 */
export async function purgeContactMessages({ db, now }: { db: Db; now: () => Date }): Promise<ContactPurgeSummary> {
  const at = now();
  return db.transaction(async (tx) => {
    const { handled, unhandled } = await purgePersonalDetails(tx, {
      handledBefore: new Date(at.getTime() - HANDLED_RETENTION_DAYS * DAY_MS),
      receivedBefore: new Date(at.getTime() - UNHANDLED_RETENTION_DAYS * DAY_MS),
      now: at,
    });
    const purged = handled + unhandled;
    if (purged > 0) {
      await insertAuditEvent(tx, { actorUserId: null, action: "contact_message.purge", entityType: "contact_message", outcome: "success", changeSummary: { purged, handled, unhandled } });
    }
    return { purged, handled, unhandled };
  });
}
