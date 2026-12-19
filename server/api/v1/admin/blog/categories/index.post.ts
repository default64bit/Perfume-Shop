import { setResponseStatus } from "h3";
import { adminBlogCategoryInputSchema } from "../../../../../../shared/schemas/admin-blog";
import { createAdminBlogCategory } from "../../../../../services/admin-blog.service";
import { auditContext } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-blog");
  const input = await parseBody(event, adminBlogCategoryInputSchema);
  const category = await createAdminBlogCategory({ db: useDb() }, auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return category;
});
