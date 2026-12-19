import { adminBlogArticlesQuerySchema } from "../../../../../../shared/schemas/admin-blog";
import { listAdminBlogArticles } from "../../../../../services/admin-blog.service";
import { imageOwnerDeps } from "../../../../../utils/admin-handlers";
import { parseQuery } from "../../../../../utils/parse-query";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-blog");
  const query = parseQuery(event, adminBlogArticlesQuerySchema);
  return listAdminBlogArticles(imageOwnerDeps(), query);
});
