import { faqUpdateSchema } from "../../../../../../shared/schemas/admin-shop-content";
import { updateFaq } from "../../../../../services/admin-faqs.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// The four texts of one entry (`409 stale_content` when it changed since it was loaded).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-shop-content");
  const id = uuidParam(event);
  const input = await parseBody(event, faqUpdateSchema);
  return updateFaq({ db: useDb() }, auditContext(event, actor), id, input);
});
