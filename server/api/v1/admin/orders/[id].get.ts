import { getAdminOrderDetail } from "../../../../services/admin-order-detail.service";
import { uuidParam } from "../../../../utils/admin-handlers";
import { requirePermission } from "../../../../utils/require-auth";

// Everything on the order page plus the actions this admin may take now. Read-only: no audit, no lazy expiry.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "view-orders");
  return getAdminOrderDetail({ db: useDb(), mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl }, actor, uuidParam(event));
});
