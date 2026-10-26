import { adminWalletListQuerySchema } from "../../../../../shared/schemas/admin-wallets";
import { listAdminWallets } from "../../../../services/admin-wallets.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-wallets");
  return listAdminWallets({ db: useDb() }, parseQuery(event, adminWalletListQuerySchema));
});
