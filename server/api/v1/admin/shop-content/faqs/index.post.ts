import { faqCreateSchema } from "../../../../../../shared/schemas/admin-shop-content";
import { createFaq } from "../../../../../services/admin-faqs.service";
import { auditContext } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// A new FAQ entry, appended to the end and public at once.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-shop-content");
  const input = await parseBody(event, faqCreateSchema);
  const faq = await createFaq({ db: useDb() }, auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return faq;
});
