import { faqOrderSchema } from "../../../../../../shared/schemas/admin-shop-content";
import { reorderFaqs } from "../../../../../services/admin-faqs.service";
import { auditContext } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// The complete new order (`409 stale_order` when the ids are not exactly the current entries).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-shop-content");
  const input = await parseBody(event, faqOrderSchema);
  return reorderFaqs({ db: useDb() }, auditContext(event, actor), input);
});
