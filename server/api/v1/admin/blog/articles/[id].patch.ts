import { adminBlogArticleUpdateSchema } from "../../../../../../shared/schemas/admin-blog";
import { updateAdminBlogArticle } from "../../../../../services/admin-blog.service";
import { parseBlogArticleBody } from "../../../../../utils/admin-blog-body";
import { auditContext, imageOwnerDeps, uuidParam } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-blog");
  const id = uuidParam(event);
  const input = await parseBlogArticleBody(event, adminBlogArticleUpdateSchema);
  return updateAdminBlogArticle(imageOwnerDeps(), auditContext(event, actor), id, input);
});
