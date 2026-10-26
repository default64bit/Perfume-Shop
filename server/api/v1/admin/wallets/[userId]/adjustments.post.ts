import { walletAdjustmentBodySchema } from "../../../../../../shared/schemas/admin-wallets";
import { adjustWallet } from "../../../../../services/admin-wallets.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// Posts a wallet adjustment: `view-wallets` and `adjust-wallets`. 201 for a new entry, 200 for an idempotent replay.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-wallets");
  const actor = await requirePermission(event, "adjust-wallets");
  const userId = uuidParam(event, "userId");
  const body = await parseBody(event, walletAdjustmentBodySchema);
  const { result, replayed } = await adjustWallet({ db: useDb() }, actor, auditContext(event, actor), userId, body);
  setResponseStatus(event, replayed ? 200 : 201);
  return result;
});
