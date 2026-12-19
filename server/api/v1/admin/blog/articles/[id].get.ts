import { getAdminBlogArticle } from "../../../../../services/admin-blog.service";
import { imageOwnerDeps, uuidParam } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-blog");
  return getAdminBlogArticle(imageOwnerDeps(), uuidParam(event));
});
