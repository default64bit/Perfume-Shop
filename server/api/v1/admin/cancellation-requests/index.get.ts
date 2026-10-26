import { adminCancellationListQuerySchema } from "../../../../../shared/schemas/cancellation-requests";
import { listCancellationRequests } from "../../../../services/admin-cancellation-requests.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "review-cancellation-requests");
  return listCancellationRequests({ db: useDb() }, parseQuery(event, adminCancellationListQuerySchema));
});
