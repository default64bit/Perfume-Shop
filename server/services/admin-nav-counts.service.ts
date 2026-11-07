import type { Db } from "../database/types";
import { ADMIN_NAV_COUNT_PERMISSIONS } from "../../shared/constants/admin-nav";
import { adminNavCountsSchema, type AdminNavCounts } from "../../shared/schemas/admin-nav-counts";
import { countNeedsAction } from "../repositories/admin-orders.repository";
import { countPending as countPendingRequests } from "../repositories/cancellation-requests.repository";
import { countPendingReviews } from "../repositories/admin-reviews.repository";
import { countNewUnpurged } from "../repositories/contact-messages.repository";
import { countNeedsReview } from "../repositories/reconciliation-cases.repository";
import { countInboxUnread, newestInboxItem } from "./admin-inbox.service";
import type { AdminActor } from "./authorization";

/**
 * The bell's count (any admin) and the queue counts for the admin menu. Each queue count is computed, and included, only when the actor holds
 * the permission that owns it; a new queue adds one entry here and one in `ADMIN_NAV_COUNT_PERMISSIONS`.
 */
export async function getNavCounts({ db }: { db: Db }, actor: AdminActor): Promise<AdminNavCounts> {
  const counts: AdminNavCounts = { inboxUnread: await countInboxUnread({ db }, actor), newest: await newestInboxItem({ db }, actor) };
  if (actor.has(ADMIN_NAV_COUNT_PERMISSIONS.pendingReviews)) counts.pendingReviews = await countPendingReviews(db);
  if (actor.has(ADMIN_NAV_COUNT_PERMISSIONS.ordersNeedingAction)) counts.ordersNeedingAction = await countNeedsAction(db);
  if (actor.has(ADMIN_NAV_COUNT_PERMISSIONS.pendingCancellationRequests)) counts.pendingCancellationRequests = await countPendingRequests(db);
  // The needs-review cases only: the likely-returned-automatically ones never badge the menu.
  if (actor.has(ADMIN_NAV_COUNT_PERMISSIONS.openReconciliationCases)) counts.openReconciliationCases = await countNeedsReview(db);
  if (actor.has(ADMIN_NAV_COUNT_PERMISSIONS.newContactMessages)) counts.newContactMessages = await countNewUnpurged(db);
  return adminNavCountsSchema.parse(counts);
}
