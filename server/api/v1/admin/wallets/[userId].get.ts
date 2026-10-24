import { getAdminWallet } from "../../../../services/admin-wallets.service";
import { uuidParam } from "../../../../utils/admin-handlers";
import { requirePermission } from "../../../../utils/require-auth";

// One user's balances, holds and pending payments. Keyed by user id, so a user with no wallet row reads as zeros.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "view-wallets");
  return getAdminWallet({ db: useDb() }, actor.userId, uuidParam(event, "userId"));
});
