import { setResponseStatus } from "h3";
import { adminBlogArticleCreateSchema } from "../../../../../../shared/schemas/admin-blog";
import { createAdminBlogArticle } from "../../../../../services/admin-blog.service";
import { parseBlogArticleBody } from "../../../../../utils/admin-blog-body";
import { auditContext, imageOwnerDeps } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-blog");
  const input = await parseBlogArticleBody(event, adminBlogArticleCreateSchema);
  const article = await createAdminBlogArticle(imageOwnerDeps(), auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return article;
});
