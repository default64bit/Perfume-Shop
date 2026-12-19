import { adminBlogCategoriesQuerySchema } from "../../../../../../shared/schemas/admin-blog";
import { listAdminBlogCategories } from "../../../../../services/admin-blog.service";
import { parseQuery } from "../../../../../utils/parse-query";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-blog");
  const query = parseQuery(event, adminBlogCategoriesQuerySchema);
  return listAdminBlogCategories({ db: useDb() }, query);
});
