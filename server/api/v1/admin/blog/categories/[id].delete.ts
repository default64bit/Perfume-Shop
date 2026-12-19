import { setResponseStatus } from "h3";
import { deleteAdminBlogCategory } from "../../../../../services/admin-blog.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-blog");
  await deleteAdminBlogCategory({ db: useDb() }, auditContext(event, actor), uuidParam(event));
  setResponseStatus(event, 204);
  return null;
});
