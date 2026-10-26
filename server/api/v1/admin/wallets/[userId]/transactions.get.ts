import { adminWalletTransactionsQuerySchema } from "../../../../../../shared/schemas/admin-wallets";
import { listAdminWalletTransactions } from "../../../../../services/admin-wallets.service";
import { uuidParam } from "../../../../../utils/admin-handlers";
import { parseQuery } from "../../../../../utils/parse-query";
import { requirePermission } from "../../../../../utils/require-auth";

// The ledger history needs `view-wallet-transactions` in addition to `view-wallets`.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-wallets");
  await requirePermission(event, "view-wallet-transactions");
  return listAdminWalletTransactions({ db: useDb() }, uuidParam(event, "userId"), parseQuery(event, adminWalletTransactionsQuerySchema));
});
