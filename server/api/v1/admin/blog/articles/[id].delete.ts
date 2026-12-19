import { setResponseStatus } from "h3";
import { deleteAdminBlogArticle } from "../../../../../services/admin-blog.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-blog");
  await deleteAdminBlogArticle({ db: useDb() }, auditContext(event, actor), uuidParam(event));
  setResponseStatus(event, 204);
  return null;
});
