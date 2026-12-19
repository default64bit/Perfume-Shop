import { adminBlogCategoryInputSchema } from "../../../../../../shared/schemas/admin-blog";
import { updateAdminBlogCategory } from "../../../../../services/admin-blog.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-blog");
  const id = uuidParam(event);
  const input = await parseBody(event, adminBlogCategoryInputSchema);
  return updateAdminBlogCategory({ db: useDb() }, auditContext(event, actor), id, input);
});
