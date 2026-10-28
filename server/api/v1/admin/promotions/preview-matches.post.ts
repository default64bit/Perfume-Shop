import { promotionPreviewSchema } from "../../../../../shared/schemas/admin-promotions";
import { PRIVATE_CACHE_CONTROL } from "../../../../../shared/utils/route-rules";
import { previewPromotionMatches } from "../../../../services/admin-promotions.service";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

/** A read-only count of published perfumes a target would cover. It does not save the Promotion. */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, "cache-control", PRIVATE_CACHE_CONTROL);
  await requirePermission(event, "manage-discounts");
  const input = await parseBody(event, promotionPreviewSchema);
  return previewPromotionMatches({ db: useDb() }, input);
});
