import type { Db } from "../database/types";
import { insertAuditEvent } from "../repositories/admin-audit.repository";
import { deleteStale } from "../repositories/admin-push-subscriptions.repository";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A push device with no successful delivery for this long (from creation when it never had one) is purged (notifications spec). */
export const PUSH_SUBSCRIPTION_RETENTION_DAYS = 90;

/**
 * Deletes the stale push devices. A run that purged something writes one system-actor audit event holding the count
 * only (no endpoint, keys or label); a run that purged nothing writes none.
 */
export async function purgeStalePushSubscriptions({ db, now }: { db: Db; now: () => Date }): Promise<number> {
  const cutoff = new Date(now().getTime() - PUSH_SUBSCRIPTION_RETENTION_DAYS * DAY_MS);
  return db.transaction(async (tx) => {
    const purged = await deleteStale(tx, cutoff);
    if (purged > 0) {
      await insertAuditEvent(tx, { actorUserId: null, action: "admin_push_subscription.delete", entityType: "admin_push_subscription", outcome: "success", changeSummary: { purged, reason: "inactive_90_days" } });
    }
    return purged;
  });
}
