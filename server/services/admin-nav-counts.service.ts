import type { Db } from "../database/types";
import { ADMIN_NAV_COUNT_PERMISSIONS } from "../../shared/constants/admin-nav";
import { adminNavCountsSchema, type AdminNavCounts } from "../../shared/schemas/admin-nav-counts";
import { countNeedsAction } from "../repositories/admin-orders.repository";
import { countPending as countPendingRequests } from "../repositories/cancellation-requests.repository";
import { countPendingReviews } from "../repositories/admin-reviews.repository";
import { countNeedsReview } from "../repositories/reconciliation-cases.repository";
import type { AdminActor } from "./authorization";

/**
 * The queue counts for the admin menu. Each count is computed, and included, only when the actor holds
 * the permission that owns it; a new queue adds one entry here and one in `ADMIN_NAV_COUNT_PERMISSIONS`.
 */
export async function getNavCounts({ db }: { db: Db }, actor: AdminActor): Promise<AdminNavCounts> {
  const counts: AdminNavCounts = {};
  if (actor.has(ADMIN_NAV_COUNT_PERMISSIONS.pendingReviews)) counts.pendingReviews = await countPendingReviews(db);
  if (actor.has(ADMIN_NAV_COUNT_PERMISSIONS.ordersNeedingAction)) counts.ordersNeedingAction = await countNeedsAction(db);
  if (actor.has(ADMIN_NAV_COUNT_PERMISSIONS.pendingCancellationRequests)) counts.pendingCancellationRequests = await countPendingRequests(db);
  // The needs-review cases only: the likely-returned-automatically ones never badge the menu.
  if (actor.has(ADMIN_NAV_COUNT_PERMISSIONS.openReconciliationCases)) counts.openReconciliationCases = await countNeedsReview(db);
  return adminNavCountsSchema.parse(counts);
}
