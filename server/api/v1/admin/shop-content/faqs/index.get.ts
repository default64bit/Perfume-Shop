import { listFaqs } from "../../../../../services/admin-faqs.service";
import { requirePermission } from "../../../../../utils/require-auth";

// Every FAQ entry in public order; the FAQ tab has no pagination.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-shop-content");
  return listFaqs({ db: useDb() });
});
