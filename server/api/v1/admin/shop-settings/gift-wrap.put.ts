import { giftWrapSaveSchema } from "../../../../../shared/schemas/admin-shop-settings";
import { saveGiftWrap } from "../../../../services/admin-shop-settings.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// The gift-wrap fee; null turns gift wrap off (`409 stale_settings` when the row moved on).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-gift-wrap-settings");
  const input = await parseBody(event, giftWrapSaveSchema);
  return saveGiftWrap({ db: useDb() }, auditContext(event, actor), input);
});
